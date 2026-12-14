"""CSV import on Postgres: preview (auto-fill, errors, duplicates), commit, undo, limits and
the refusal of anything that looks like a card or account number."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Category, Merchant
from app.models.enums import DataStatus, MerchantConfidence
from app.services.dev_seed import DEV_TIMEZONE, seed_dev_user
from app.services.imports import MAX_IMPORT_ROWS, looks_like_account_number
from app.services.recurring import user_today
from tests.db.conftest import make_catalog

TODAY = user_today(DEV_TIMEZONE)
DAY = (TODAY - timedelta(days=3)).isoformat()


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    cat.card.data_status = DataStatus.VERIFIED
    cat.card.last_verified_on = date(2000, 1, 1)
    streaming = Category(slug="streaming", name="Streaming services")
    groceries = Category(slug="groceries", name="Groceries")
    session.add_all([streaming, groceries])
    await session.flush()
    session.add_all(
        [
            Merchant(
                slug="netflix",
                name="Netflix",
                default_category_id=streaming.id,
                confidence=MerchantConfidence.HIGH,
            ),
            Merchant(
                slug="costco",
                name="Costco",
                aliases=["Costco Wholesale"],
                default_category_id=groceries.id,
                confidence=MerchantConfidence.MEDIUM,
            ),
        ]
    )
    await session.commit()
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local", max_request_bytes=1_048_576)
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def _card(client: httpx.AsyncClient) -> str:
    resp = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": "test-card", "opened_on": "2024-01-01"}
    )
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


def row(**kw: Any) -> dict[str, Any]:
    return {"occurred_on": DAY, "amount_cents": 1599, "merchant_text": "Netflix", **kw}


async def test_preview_autofills_flags_errors_and_duplicates(client: httpx.AsyncClient) -> None:
    card = await _card(client)
    # Already logged: Netflix on the card, same day and amount.
    logged = await client.post(
        "/api/v1/transactions",
        json={
            "occurred_on": DAY,
            "amount_cents": 1599,
            "merchant_slug": "netflix",
            "user_card_id": card,
        },
    )
    assert logged.status_code == 201
    rows = [
        row(user_card_id=card),  # 0: duplicate of the logged one
        row(merchant_text="COSTCO WHSE #0123", amount_cents=-2500),  # 1: refund, contained
        row(merchant_text="costco wholesale", amount_cents=2500, kind="refund"),  # 2: alias
        row(merchant_text="Corner cafe", category="Dining"),  # 3: category by name
        row(merchant_text="Corner cafe", category="Dining"),  # 4: in-file duplicate of 3
        row(merchant_text="Mystery shop"),  # 5: no category
        row(merchant_text="Corner cafe", category="nope"),  # 6: unknown category
        row(occurred_on=(TODAY + timedelta(days=5)).isoformat(), category="dining"),  # 7
        row(amount_cents=0, category="dining"),  # 8: zero
        row(user_card_id="00000000-0000-0000-0000-000000000009"),  # 9: not your card
        row(occurred_on="2023-06-01", user_card_id=card),  # 10: card not open yet
    ]
    resp = await client.post("/api/v1/transactions/import/preview", json={"rows": rows})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    out = body["rows"]
    assert body["row_count"] == 11

    assert out[0]["duplicate"] == "existing"
    assert out[0]["category"]["slug"] == "streaming"
    assert out[0]["category_source"] == "merchant"
    assert out[0]["merchant"]["slug"] == "netflix"
    assert out[0]["card"]["id"] == card

    assert (out[1]["kind"], out[1]["amount_cents"]) == ("refund", 2500)
    assert out[1]["merchant"]["slug"] == "costco"
    assert out[1]["merchant_text"] == "COSTCO WHSE #0123"
    assert (out[1]["category"]["slug"], out[1]["category_source"]) == ("groceries", "import_rule")

    assert out[2]["kind"] == "refund"
    assert out[2]["merchant_text"] == "Costco"
    assert out[2]["category_source"] == "merchant"

    assert (out[3]["category"]["slug"], out[3]["category_source"]) == ("dining", "user")
    assert out[3]["duplicate"] is None
    assert (out[4]["duplicate"], out[4]["duplicate_of_row"]) == ("in_file", 3)

    assert out[5]["errors"] == ["Pick a category: we don't know this merchant."]
    assert out[6]["errors"] == ["Unknown category: pick one."]
    assert out[7]["errors"] == ["The date can't be in the future."]
    assert out[8]["errors"] == ["The amount can't be zero."]
    assert out[9]["errors"] == ["That card isn't in your wallet."]
    assert out[10]["errors"] == ["That card wasn't open on this date."]
    assert body["error_count"] == 6
    # Rows 4 and 6 repeat row 3's date, amount, merchant and card (categories don't count).
    assert out[6]["duplicate_of_row"] == 3
    assert body["duplicate_count"] == 3

    # Nothing was saved by the preview.
    listed = (await client.get("/api/v1/transactions")).json()
    assert listed["total_count"] == 1


async def test_commit_requires_valid_rows_and_undo_removes_the_batch(
    client: httpx.AsyncClient,
) -> None:
    card = await _card(client)
    bad = await client.post(
        "/api/v1/transactions/import",
        json={"rows": [row(), row(merchant_text="Mystery shop")]},
    )
    assert bad.status_code == 422
    assert bad.json()["rows"] == [
        {"index": 1, "errors": ["Pick a category: we don't know this merchant."]}
    ]
    assert (await client.get("/api/v1/transactions")).json()["total_count"] == 0

    good = await client.post(
        "/api/v1/transactions/import",
        json={
            "rows": [row(user_card_id=card), row(merchant_text="Costco", amount_cents=-500)],
            "source_label": "november.csv",
        },
    )
    assert good.status_code == 201, good.text
    batch = good.json()
    assert (batch["row_count"], batch["remaining_count"], batch["source_label"]) == (
        2,
        2,
        "november.csv",
    )
    listed = (await client.get("/api/v1/transactions")).json()
    assert listed["total_count"] == 2
    assert {t["source"] for t in listed["transactions"]} == {"csv"}
    assert listed["refunds_cents"] == 500

    # A manual deletion shows in the batch's remaining count.
    first = listed["transactions"][0]["id"]
    assert (await client.delete(f"/api/v1/transactions/{first}")).status_code == 204
    batches = (await client.get("/api/v1/transactions/import/batches")).json()["batches"]
    assert [(b["id"], b["remaining_count"]) for b in batches] == [(batch["id"], 1)]

    undo = await client.delete(f"/api/v1/transactions/import/batches/{batch['id']}")
    assert undo.status_code == 200
    assert undo.json() == {"removed_count": 1}
    assert (await client.get("/api/v1/transactions")).json()["total_count"] == 0
    assert (await client.get("/api/v1/transactions/import/batches")).json()["batches"] == []
    again = await client.delete(f"/api/v1/transactions/import/batches/{batch['id']}")
    assert again.status_code == 404


@pytest.mark.parametrize(
    "bad",
    [
        {"merchant_text": "AMAZON 4111 1111 1111 1111"},
        {"merchant_text": "Shop", "note": "card 4111-1111-1111-1111"},
        {"merchant_text": "Paid with XXXX1234"},
        {"merchant_text": "Shop ****-1234"},
        {"category": "123456789012"},
    ],
)
async def test_card_number_like_values_are_refused(
    client: httpx.AsyncClient, bad: dict[str, str]
) -> None:
    for path in ("/api/v1/transactions/import/preview", "/api/v1/transactions/import"):
        resp = await client.post(path, json={"rows": [row(**bad)]})
        assert resp.status_code == 422, resp.text
        # The rejected value is never echoed back.
        assert "1111" not in resp.text
        assert "XXXX" not in resp.text
    assert (await client.get("/api/v1/transactions")).json()["total_count"] == 0


async def test_unknown_columns_labels_and_row_limits_are_refused(client: httpx.AsyncClient) -> None:
    path = "/api/v1/transactions/import/preview"
    for rows in (
        [row(card_number="4111")],
        [row(last4="1234")],
        [row(expiration="12/30")],
        [],
        [row()] * (MAX_IMPORT_ROWS + 1),
    ):
        assert (await client.post(path, json={"rows": rows})).status_code == 422
    label = {"rows": [row()], "source_label": "acct 1234 5678 9012 3456"}
    assert (await client.post(path, json=label)).status_code == 422
    # Exactly the limit is fine.
    ok = await client.post(path, json={"rows": [row()] * MAX_IMPORT_ROWS})
    assert ok.status_code == 200
    assert ok.json()["duplicate_count"] == MAX_IMPORT_ROWS - 1


async def test_import_needs_a_session(app_factory: Callable[..., FastAPI]) -> None:
    app = app_factory(auth_mode="accounts")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        assert (await c.get("/api/v1/transactions/import/batches")).status_code == 401


def test_account_number_patterns() -> None:
    assert looks_like_account_number("4111111111111111")
    assert looks_like_account_number("xx-1234")
    assert not looks_like_account_number("x1234")  # one mask character isn't a mask
    assert looks_like_account_number("Card XXXX-XXXX-XXXX-1234")
    assert looks_like_account_number("•••• 4321")
    assert not looks_like_account_number("STARBUCKS #12345 SEATTLE")
    assert not looks_like_account_number("BOXX1234 STORE")  # a name, not a mask
    assert not looks_like_account_number("Order 2026-12-01")
