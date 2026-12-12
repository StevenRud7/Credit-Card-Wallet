"""Wallet CRUD (dev_local user) and the catalog detail/search endpoints, on Postgres."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    CardCategoryExclusion,
    CardFee,
    Category,
    ChoiceCategoryOption,
    DataSource,
    FieldProvenance,
    Issuer,
    Merchant,
    PointPoolingRule,
    RewardProgram,
    UserCard,
)
from app.models.enums import (
    ChangeFrequency,
    DataSourceKind,
    DataStatus,
    MerchantConfidence,
    ProgramKind,
)
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import Catalog, make_catalog, make_user

TODAY = datetime.now(UTC).date()


@pytest.fixture
async def catalog(session: AsyncSession) -> Catalog:
    cat = await make_catalog(session)
    cat.card.data_status = DataStatus.VERIFIED
    cat.card.last_verified_on = TODAY
    session.add(CardFee(card_id=cat.card.id, annual_fee_cents=9500, valid_from=TODAY))
    await session.commit()
    return cat


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
    catalog: Catalog,
) -> AsyncIterator[httpx.AsyncClient]:
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def add(client: httpx.AsyncClient, **overrides: object) -> httpx.Response:
    body = {"card_slug": "test-card", "opened_on": "2024-03-15", "nickname": "Daily"} | overrides
    return await client.post("/api/v1/wallet/cards", json=body)


async def test_wallet_add_list_update_remove(client: httpx.AsyncClient) -> None:
    created = await add(client)
    assert created.status_code == 201
    card = created.json()
    assert card["card"]["name"] == "Test Card"
    assert card["card"]["annual_fee_cents"] == 9500
    assert card["member"]["name"] == "Me"
    assert card["status"] == "open"

    listed = (await client.get("/api/v1/wallet/cards")).json()["cards"]
    assert [c["id"] for c in listed] == [card["id"]]

    closed = await client.patch(
        f"/api/v1/wallet/cards/{card['id']}",
        json={"status": "closed", "closed_on": "2026-01-10", "notes": "Downgraded"},
    )
    assert closed.status_code == 200
    assert closed.json()["closed_on"] == "2026-01-10"
    reopened = await client.patch(f"/api/v1/wallet/cards/{card['id']}", json={"status": "open"})
    assert reopened.json()["closed_on"] is None

    assert (await client.delete(f"/api/v1/wallet/cards/{card['id']}")).status_code == 204
    assert (await client.get("/api/v1/wallet/cards")).json()["cards"] == []


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"card_slug": "no-such-card"}, "catalog"),
        ({"opened_on": (TODAY + timedelta(days=5)).isoformat()}, "future"),
        ({"status": "closed"}, "closed"),
        ({"status": "closed", "closed_on": "2020-01-01"}, "on or after"),
        ({"nickname": "4111 1111 1111 1111"}, "card or account numbers"),
        ({"notes": "acct 123456789012"}, "card or account numbers"),
    ],
)
async def test_wallet_validation(
    client: httpx.AsyncClient, overrides: dict[str, object], message: str
) -> None:
    resp = await add(client, **overrides)
    assert resp.status_code == 422
    assert message in resp.json()["detail"]


async def test_other_users_cards_are_not_found(
    client: httpx.AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    other_user, other_member = await make_user(session, "Someone else")
    theirs = UserCard(
        user_id=other_user,
        member_id=other_member,
        card_id=catalog.card.id,
        opened_on=date(2023, 1, 1),
    )
    session.add(theirs)
    await session.commit()
    path = f"/api/v1/wallet/cards/{theirs.id}"
    assert (await client.patch(path, json={"nickname": "mine now"})).status_code == 404
    assert (await client.delete(path)).status_code == 404
    assert (await client.get("/api/v1/wallet/cards")).json()["cards"] == []
    # Another user's household member can't be used either.
    stolen = await add(client, member_id=str(other_member))
    assert stolen.status_code == 422


async def test_catalog_filters_detail_and_reference_lists(
    client: httpx.AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    superstores = Category(slug="superstores", name="Superstores")
    cash_program = RewardProgram(
        slug="pool-points", name="Pool Points", kind=ProgramKind.POINTS, default_cpp=Decimal(2)
    )
    session.add_all([superstores, cash_program])
    await session.flush()
    source = DataSource(kind=DataSourceKind.ISSUER_PAGE, url="https://test-bank.example/card")
    session.add_all(
        [
            source,
            CardCategoryExclusion(card_id=catalog.card.id, category_id=superstores.id),
            ChoiceCategoryOption(
                card_id=catalog.card.id,
                category_ids=[catalog.category.id, superstores.id],
                change_frequency=ChangeFrequency.MONTHLY,
            ),
            PointPoolingRule(
                card_id=catalog.card.id,
                pools_into_program_id=cash_program.id,
                requires_any_card_ids=[catalog.card.id],
            ),
            Merchant(
                slug="whole-foods",
                name="Whole Foods Market",
                aliases=["Whole Foods", "WFM"],
                default_category_id=catalog.category.id,
                confidence=MerchantConfidence.HIGH,
            ),
        ]
    )
    await session.flush()
    session.add(
        FieldProvenance(
            entity_type="card",
            entity_id=catalog.card.id,
            field="sources",
            source_id=source.id,
            verified_on=TODAY,
            verified_by="Tester",
        )
    )
    await session.commit()

    async def slugs(**params: str | int) -> list[str]:
        body = (await client.get("/api/v1/catalog/cards", params=params)).json()
        return [c["slug"] for c in body["cards"]]

    assert await slugs() == ["test-card"]
    assert await slugs(issuer="test-bank") == ["test-card"]
    assert await slugs(issuer="other-bank") == []
    assert await slugs(max_fee_cents=10000) == ["test-card"]
    assert await slugs(max_fee_cents=0) == []
    assert await slugs(q="test") == ["test-card"]
    assert await slugs(q="platinum") == []
    bad = await client.get("/api/v1/catalog/cards", params={"bogus": "1"})
    assert bad.status_code == 422

    detail = await client.get("/api/v1/catalog/cards/test-card")
    assert detail.status_code == 200
    card = detail.json()["card"]
    assert card["issuer_slug"] == "test-bank"
    assert card["exclusions"] == ["Superstores"]
    assert card["pooling"][0]["pools_into"]["slug"] == "pool-points"
    assert card["pooling"][0]["requires_any"] == ["Test Card"]
    assert card["sources"] == [{"url": "https://test-bank.example/card", "kind": "issuer_page"}]
    assert card["verified_by"] == "Tester"
    assert card["choice_options"] == [
        {"categories": ["Dining", "Superstores"], "change_frequency": "monthly"}
    ]
    assert (await client.get("/api/v1/catalog/cards/nope")).status_code == 404

    programs = (await client.get("/api/v1/catalog/programs")).json()
    assert {p["slug"] for p in programs} >= {"test-points", "pool-points"}
    categories = (await client.get("/api/v1/catalog/categories")).json()
    assert {c["slug"] for c in categories} == {"dining", "superstores"}

    by_prefix = await client.get("/api/v1/catalog/merchants", params={"query": "whole"})
    assert [m["slug"] for m in by_prefix.json()] == ["whole-foods"]
    by_alias = await client.get("/api/v1/catalog/merchants", params={"query": "wfm"})
    assert by_alias.json()[0]["default_category"] == {"slug": "dining", "name": "Dining"}
    assert (await client.get("/api/v1/catalog/merchants", params={"query": "zzz"})).json() == []


async def test_unverified_cards_cannot_be_added(
    client: httpx.AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    issuer = await session.get(Issuer, catalog.card.issuer_id)
    assert issuer is not None
    catalog.card.data_status = DataStatus.NEEDS_REVIEW
    await session.commit()
    assert (await add(client)).status_code == 422
