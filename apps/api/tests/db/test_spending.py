"""Transactions and quick-add on Postgres (dev_local user)."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import CardFee, Category, Merchant, Transaction, UserCard
from app.models.enums import (
    CategorySource,
    DataStatus,
    MerchantConfidence,
    TransactionSource,
)
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import Catalog, make_catalog, make_user

TODAY = datetime.now(UTC).date()


@pytest.fixture
async def setup(session: AsyncSession) -> tuple[Catalog, Category]:
    cat = await make_catalog(session)
    cat.card.data_status = DataStatus.VERIFIED
    cat.card.last_verified_on = TODAY
    groceries = Category(slug="groceries", name="Groceries")
    session.add_all([CardFee(card_id=cat.card.id, annual_fee_cents=0, valid_from=TODAY), groceries])
    await session.flush()
    session.add_all(
        [
            Merchant(
                slug="whole-foods",
                name="Whole Foods Market",
                aliases=["Whole Foods"],
                default_category_id=groceries.id,
                confidence=MerchantConfidence.HIGH,
            ),
            Merchant(
                slug="chipotle",
                name="Chipotle",
                default_category_id=cat.category.id,
                confidence=MerchantConfidence.HIGH,
            ),
        ]
    )
    await session.commit()
    return cat, groceries


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    setup: tuple[Catalog, Category],
) -> AsyncIterator[httpx.AsyncClient]:
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def wallet_card(client: httpx.AsyncClient, opened: str = "2024-01-01") -> str:
    resp = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": "test-card", "opened_on": opened}
    )
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


async def add(client: httpx.AsyncClient, **body: object) -> httpx.Response:
    payload = {"occurred_on": TODAY.isoformat(), "amount_cents": 4250} | body
    return await client.post("/api/v1/transactions", json=payload)


async def test_category_comes_from_merchant_and_can_be_overridden(
    client: httpx.AsyncClient,
) -> None:
    card_id = await wallet_card(client)
    by_slug = await add(client, merchant_slug="whole-foods", user_card_id=card_id)
    assert by_slug.status_code == 201
    tx = by_slug.json()
    assert tx["category"] == {"slug": "groceries", "name": "Groceries"}
    assert tx["category_source"] == "merchant"
    assert tx["merchant"]["slug"] == "whole-foods"
    assert tx["card"]["name"] == "Test Card"
    assert tx["kind"] == "purchase"

    # A typed alias links to the catalog merchant.
    typed = (await add(client, merchant_text="whole foods")).json()
    assert typed["merchant"]["slug"] == "whole-foods"
    assert typed["merchant_text"] == "Whole Foods Market"
    assert typed["card"] is None  # unknown card

    override = (await add(client, merchant_slug="whole-foods", category_slug="dining")).json()
    assert override["category"]["slug"] == "dining"
    assert override["category_source"] == "user"

    unknown = await add(client, merchant_text="Corner Bakery Co")
    assert unknown.status_code == 422
    assert "Pick a category" in unknown.json()["detail"]
    with_cat = (await add(client, merchant_text="Corner Bakery Co", category_slug="dining")).json()
    assert with_cat["merchant"] is None
    assert with_cat["merchant_text"] == "Corner Bakery Co"


async def test_refunds_list_filters_and_totals(client: httpx.AsyncClient) -> None:
    card_id = await wallet_card(client)
    await add(client, merchant_slug="whole-foods", amount_cents=10000, user_card_id=card_id)
    await add(client, merchant_slug="chipotle", amount_cents=1500, occurred_on="2026-01-05")
    refund = await add(client, merchant_slug="whole-foods", amount_cents=2500, kind="refund")
    assert refund.json()["kind"] == "refund"
    assert refund.json()["amount_cents"] == 2500

    body = (await client.get("/api/v1/transactions")).json()
    assert body["total_count"] == 3
    assert body["purchases_cents"] == 11500
    assert body["refunds_cents"] == 2500
    assert body["transactions"][-1]["occurred_on"] == "2026-01-05"  # newest first

    async def count(**params: str) -> int:
        resp = await client.get("/api/v1/transactions", params=params)
        assert resp.status_code == 200, resp.text
        n: int = resp.json()["total_count"]
        return n

    assert await count(category="dining") == 1
    assert await count(q="whole") == 2
    assert await count(user_card_id=card_id) == 1
    assert await count(**{"from": "2026-02-01"}) == 2
    assert await count(to="2026-01-31") == 1
    bad = await client.get("/api/v1/transactions", params={"nope": "1"})
    assert bad.status_code == 422


async def test_edit_and_delete(client: httpx.AsyncClient) -> None:
    tx = (await add(client, merchant_slug="chipotle")).json()
    path = f"/api/v1/transactions/{tx['id']}"
    changed = await client.patch(path, json={"merchant_slug": "whole-foods", "amount_cents": 999})
    assert changed.status_code == 200
    assert changed.json()["category"]["slug"] == "groceries"  # follows the new merchant
    assert changed.json()["amount_cents"] == 999
    as_refund = await client.patch(path, json={"kind": "refund"})
    assert as_refund.json()["kind"] == "refund"
    assert (await client.delete(path)).status_code == 204
    assert (await client.delete(path)).status_code == 404


async def test_apple_pay_per_purchase(client: httpx.AsyncClient) -> None:
    """Unset follows the card's setting; true/false say what was used; null resets it."""
    plain = (await add(client, merchant_slug="chipotle")).json()
    assert plain["paid_with_apple_pay"] is None
    tx = (await add(client, merchant_slug="chipotle", paid_with_apple_pay=True)).json()
    assert tx["paid_with_apple_pay"] is True
    path = f"/api/v1/transactions/{tx['id']}"
    assert (await client.patch(path, json={"paid_with_apple_pay": False})).json()[
        "paid_with_apple_pay"
    ] is False
    # Another field alone leaves it as it was; null goes back to the card's setting.
    assert (await client.patch(path, json={"note": "lunch"})).json()["paid_with_apple_pay"] is False
    assert (await client.patch(path, json={"paid_with_apple_pay": None})).json()[
        "paid_with_apple_pay"
    ] is None


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"occurred_on": (TODAY + timedelta(days=5)).isoformat()}, "future"),
        ({"merchant_text": "Store 4111111111111111"}, "card or account numbers"),
        ({"note": "acct 1234 5678 9012 3456"}, "card or account numbers"),
        ({"merchant_slug": "nope"}, "Unknown merchant"),
        ({"category_slug": "nope"}, "Unknown category"),
        ({}, "Enter a merchant"),
    ],
)
async def test_validation(client: httpx.AsyncClient, body: dict[str, object], message: str) -> None:
    payload = {"merchant_slug": "chipotle"} | body
    if "merchant_text" in body or body == {}:
        payload.pop("merchant_slug")
    resp = await add(client, **payload)
    assert resp.status_code == 422
    assert message in resp.json()["detail"]


async def test_card_must_be_open_on_the_date(client: httpx.AsyncClient) -> None:
    card_id = await wallet_card(client, opened="2026-06-01")
    early = await add(
        client, merchant_slug="chipotle", user_card_id=card_id, occurred_on="2026-05-01"
    )
    assert early.status_code == 422
    assert "wasn't open" in early.json()["detail"]
    assert (await add(client, merchant_slug="chipotle", amount_cents=0)).status_code == 422


async def test_other_users_data_is_invisible(
    client: httpx.AsyncClient, session: AsyncSession, setup: tuple[Catalog, Category]
) -> None:
    cat, _ = setup
    other, member = await make_user(session, "Other")
    their_card = UserCard(
        user_id=other, member_id=member, card_id=cat.card.id, opened_on=date(2024, 1, 1)
    )
    session.add(their_card)
    await session.flush()
    theirs = Transaction(
        user_id=other,
        member_id=member,
        user_card_id=their_card.id,
        occurred_on=TODAY,
        amount_cents=500,
        merchant_text="Secret",
        category_id=cat.category.id,
        category_source=CategorySource.USER,
        source=TransactionSource.MANUAL,
    )
    session.add(theirs)
    await session.commit()
    assert (await client.get("/api/v1/transactions")).json()["total_count"] == 0
    assert (
        await client.patch(f"/api/v1/transactions/{theirs.id}", json={"note": "x"})
    ).status_code == 404
    assert (await client.delete(f"/api/v1/transactions/{theirs.id}")).status_code == 404
    stolen = await add(client, merchant_slug="chipotle", user_card_id=str(their_card.id))
    assert stolen.status_code == 422


async def test_quick_add_presets_and_suggestions(client: httpx.AsyncClient) -> None:
    card_id = await wallet_card(client)
    for _ in range(3):
        await add(client, merchant_slug="chipotle")
    await add(client, merchant_slug="whole-foods")  # only once: not suggested

    suggested = (await client.get("/api/v1/quick-add")).json()["presets"]
    assert [(p["merchant_text"], p["suggested"]) for p in suggested] == [("Chipotle", True)]

    saved = await client.post(
        "/api/v1/quick-add",
        json={
            "merchant_slug": "whole-foods",
            "user_card_id": card_id,
            "default_amount_cents": 8000,
        },
    )
    assert saved.status_code == 201
    presets = saved.json()["presets"]
    assert presets[0]["merchant_text"] == "Whole Foods Market"
    assert presets[0]["suggested"] is False
    assert presets[0]["card"]["id"] == card_id
    assert presets[0]["default_amount_cents"] == 8000
    assert presets[1]["merchant_text"] == "Chipotle"

    preset_id = presets[0]["id"]
    assert (await client.delete(f"/api/v1/quick-add/{preset_id}")).status_code == 204
    assert (await client.delete(f"/api/v1/quick-add/{preset_id}")).status_code == 404
    via = await add(client, merchant_slug="chipotle", source="quick_add")
    assert via.json()["source"] == "quick_add"
