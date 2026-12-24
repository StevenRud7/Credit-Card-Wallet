"""POST /recommendations/fit, /what-if and GET /recommendations/ecosystem on Postgres.

Covers sign-in, member scoping (household members and other users), candidate checks
(only verified personal cards), and that the API's values are the engine's, rounded to
whole cents.

Catalog (Test Points at 1.25 cents; Test Cash at 1 cent):
- flat-card: 1x everywhere (Test Points), no fee. Alice's primary member holds it.
- dining-card: 3x dining, 1x else (Test Points), $95 fee. The candidate.
- cash-card: 1% everywhere (Test Cash); pools into Test Points with a premium-card, also
  a household member's. Alice's primary member holds it too.
- premium-card: 1x (Test Points), held by Alice's partner Sam.
- draft-card (not verified) and biz-card (business): never candidates.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import HTTPConnection

from app.auth.base import CurrentUser
from app.domain import types as d
from app.domain.ecosystem import ecosystem
from app.domain.fit import analysis_period, fit, what_if
from app.models import (
    Card,
    CardFee,
    Category,
    EarnRule,
    HouseholdMember,
    PointPoolingRule,
    RewardProgram,
    Transaction,
    UserCard,
)
from app.models.enums import (
    BaseOrBonus,
    CardKind,
    CategorySource,
    DataStatus,
    EarnMatchType,
    ProgramKind,
    TransactionSource,
)
from app.repositories.wallet import TransactionRepository, UserCardRepository
from app.services.dashboard import cents
from app.services.engine_loader import load_card_terms, load_context, load_wallet
from app.services.recommendations import RecommendationService
from tests.db.conftest import make_catalog, make_user

pytestmark = pytest.mark.db

TODAY = datetime.now(UTC).date()
LONG_AGO = date(2000, 1, 1)


class HeaderAuth:
    name = "test"

    def __init__(self, users: dict[str, CurrentUser]) -> None:
        self.users = users

    async def authenticate(self, connection: HTTPConnection, session: Any) -> CurrentUser | None:
        return self.users.get(connection.headers.get("x-test-user", ""))


@dataclass
class World:
    client: httpx.AsyncClient
    alice: UUID
    me: UUID  # Alice's primary member
    sam: UUID  # Alice's partner
    bob_member: UUID
    wallet: dict[str, UUID]  # card slug -> Alice's wallet card id
    cards: dict[str, Card]

    async def post(self, path: str, body: dict[str, Any], who: str = "alice") -> httpx.Response:
        return await self.client.post(
            f"/api/v1/recommendations/{path}", json=body, headers={"X-Test-User": who}
        )

    async def get(self, path: str, who: str = "alice", **params: str) -> httpx.Response:
        return await self.client.get(
            f"/api/v1/recommendations/{path}", params=params, headers={"X-Test-User": who}
        )


async def _engine_txs(session: AsyncSession, world: World) -> list[d.Transaction]:
    start, end = analysis_period(TODAY)
    service = RecommendationService(session, world.alice)
    return await service._member_transactions(world.me, start, end)


def _rule(card: Card, match: EarnMatchType, mult: str, category_id: object = None) -> EarnRule:
    return EarnRule(
        card_id=card.id,
        base_or_bonus=BaseOrBonus.BASE if match is EarnMatchType.BASE else BaseOrBonus.BONUS,
        multiplier=Decimal(mult),
        match_type=match,
        category_id=category_id,
        valid_from=LONG_AGO,
    )


@pytest.fixture
async def world(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[World]:
    cat = await make_catalog(session)
    groceries = Category(slug="groceries", name="Groceries")
    cash = RewardProgram(slug="test-cash", name="Test Cash", kind=ProgramKind.CASH, default_cpp=1)
    session.add_all([groceries, cash])
    await session.flush()

    cards: dict[str, Card] = {}

    async def card(
        slug: str,
        *rules: tuple[EarnMatchType, str, object],
        fee: int = 0,
        program: RewardProgram = cat.program,
        **extra: Any,
    ) -> Card:
        values: dict[str, Any] = {
            "data_status": DataStatus.VERIFIED,
            "last_verified_on": LONG_AGO,
            **extra,
        }
        c = Card(
            slug=slug,
            name=slug.replace("-", " ").title(),
            issuer_id=cat.card.issuer_id,
            network_id=cat.card.network_id,
            program_id=program.id,
            color="#123456",
            **values,
        )
        session.add(c)
        await session.flush()
        session.add(CardFee(card_id=c.id, annual_fee_cents=fee, valid_from=LONG_AGO))
        session.add_all([_rule(c, m, mult, cid) for m, mult, cid in rules])
        cards[slug] = c
        return c

    base = (EarnMatchType.BASE, "1", None)
    await card("flat-card", base)
    await card("dining-card", (EarnMatchType.CATEGORY, "3", cat.category.id), base, fee=9500)
    cash_card = await card("cash-card", base, program=cash)
    premium = await card("premium-card", base)
    await card("draft-card", base, data_status=DataStatus.DRAFT, last_verified_on=None)
    await card("biz-card", base, card_kind=CardKind.BUSINESS)
    session.add(
        PointPoolingRule(
            card_id=cash_card.id,
            pools_into_program_id=cat.program.id,
            requires_any_card_ids=[premium.id],
            household=True,
        )
    )
    cash.household_sharing = {
        "allowed": True,
        "scope": "household",
        "fee_free": True,
        "max_recipients": 1,
        "confidence": "official",
        "sources": ["https://example.com/sharing"],
        "last_reviewed_on": "2026-12-13",
    }

    alice, me = await make_user(session, "alice")
    bob, bob_member = await make_user(session, "bob")
    sam_row = HouseholdMember(user_id=alice, name="Sam")
    session.add(sam_row)
    await session.flush()
    sam = sam_row.id

    repo = UserCardRepository(session, alice)
    wallet: dict[str, UUID] = {}
    for slug, member in (("flat-card", me), ("cash-card", me), ("premium-card", sam)):
        uc = await repo.add(
            UserCard(member_id=member, card_id=cards[slug].id, opened_on=date(2020, 1, 1))
        )
        wallet[slug] = uc.id
    for slug in ("flat-card", "cash-card"):
        await UserCardRepository(session, bob).add(
            UserCard(member_id=bob_member, card_id=cards[slug].id, opened_on=date(2020, 1, 1))
        )

    txs = TransactionRepository(session, alice)
    spend = [
        # Alice: $1,000 dining and $500 groceries in the last 12 months.
        (me, wallet["flat-card"], 40, 100_000, cat.category.id),
        (me, wallet["flat-card"], 50, 50_000, groceries.id),
        # Older than 12 months: ignored.
        (me, wallet["flat-card"], 400, 900_000, cat.category.id),
        # Sam's spending: only in Sam's analysis.
        (sam, wallet["premium-card"], 30, 20_000, cat.category.id),
    ]
    for member, card_id, days, amount, category in spend:
        await txs.add(
            Transaction(
                member_id=member,
                user_card_id=card_id,
                occurred_on=TODAY - timedelta(days=days),
                amount_cents=amount,
                merchant_text="Shop",
                category_id=category,
                category_source=CategorySource.USER,
                source=TransactionSource.MANUAL,
            )
        )
    await session.commit()

    app = app_factory(auth_mode="dev_local", max_request_bytes=64 * 1024)
    app.state.sessionmaker = sessionmaker
    app.state.auth_provider = HeaderAuth(
        {"alice": CurrentUser(id=alice, is_admin=False), "bob": CurrentUser(id=bob, is_admin=False)}
    )
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield World(c, alice, me, sam, bob_member, wallet, cards)


async def test_requires_sign_in(world: World) -> None:
    for resp in (
        await world.post("fit", {"card_slugs": ["dining-card"]}, who=""),
        await world.post("what-if", {}, who=""),
        await world.get("ecosystem", who=""),
    ):
        assert resp.status_code == 401


async def test_fit_on_transactions(world: World) -> None:
    resp = await world.post("fit", {"card_slugs": ["dining-card"], "basis": "logged"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["spending_source"] == "transactions"
    assert body["member"]["name"] == "alice"
    assert body["spend_cents"] == 150_000  # the 400-day-old purchase and Sam's are left out
    assert body["usage_pct"] == "50"
    result = body["results"][0]
    # Dining: 1,000 x (3 - 1) points x 1.25 cents = 2,500. Groceries tie, so the wallet's
    # card keeps them: the candidate wins 100,000 of 150,000 -> overlap 33.33%.
    assert result["marginal_rewards_cents"] == 2500
    assert result["overlap_pct"] == "33.33"
    assert result["annual_fee_cents"] == 9500
    assert result["steady_state_net_cents"] == -7000
    assert result["first_year_net_cents"] == -7000
    dining = result["categories"][0]
    assert dining["category"] == {"slug": "dining", "name": "Dining"}
    assert (dining["spend_cents"], dining["won_cents"], dining["gain_cents"]) == (
        100_000,
        100_000,
        2500,
    )
    assert dining["best_before"] == "Flat Card"
    # The highlight names the card it beats: 3x at 1.25 vs 1x at 1.25 cents. Cash Card
    # (1% pooled into Test Points through Sam's premium card) ties Flat Card; ties go by name.
    assert result["highlights"] == [
        "Dining: 3.75¢ per $1 vs 1.25¢ on your Cash Card (about +$25 a year on your spending)"
    ]
    assert result["highlights"][0] in result["reasons"]
    assert body["spending_basis"]["source"] == "transactions"
    assert len(body["disclaimers"]) == 2


async def test_fit_values_match_the_engine(world: World, session: AsyncSession) -> None:
    body = (
        await world.post("fit", {"card_slugs": ["dining-card"], "usage_pct": 80, "basis": "logged"})
    ).json()
    wallet = await load_wallet(session, world.alice)
    ctx = await load_context(session, world.alice)
    terms = (await load_card_terms(session, [world.cards["dining-card"].id]))[
        world.cards["dining-card"].id
    ]
    txs = await TransactionRepository(session, world.alice).list(limit=1000)
    engine_txs = await _engine_txs(session, world)
    # The member's own spending in the last 12 months only.
    assert len(txs) == 4
    assert len(engine_txs) == 2
    mine = [w for w in wallet if w.member_id == str(world.me)]
    others = [w for w in wallet if w.member_id != str(world.me)]
    expected = fit(
        terms,
        mine,
        ctx,
        TODAY,
        transactions=engine_txs,
        household=others,
        usage_pct=Decimal(80),
        member_id=str(world.me),
    )
    got = body["results"][0]
    assert got["marginal_rewards_cents"] == cents(expected.marginal_rewards_cents)
    assert got["first_year_net_cents"] == cents(expected.first_year_net_cents)
    assert got["overlap_pct"] == str(expected.overlap_pct)


async def test_fit_on_a_spending_profile(world: World) -> None:
    body = (
        await world.post("fit", {"card_slugs": ["dining-card"], "profile": {"dining": 120_000}})
    ).json()
    assert body["spending_source"] == "profile"
    assert body["spend_cents"] == 120_000
    # 1,200 x 2 extra points x 1.25 cents.
    assert body["results"][0]["marginal_rewards_cents"] == 3000
    assert body["results"][0]["overlap_pct"] == "0.00"


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"card_slugs": ["draft-card"]}, 422),
        ({"card_slugs": ["biz-card"]}, 422),
        ({"card_slugs": ["no-such-card"]}, 422),
        ({"card_slugs": []}, 422),
        ({"card_slugs": ["dining-card"], "profile": {"nope": 100}}, 422),
        ({"card_slugs": ["dining-card"], "profile": {"dining": -1}}, 422),
        ({"card_slugs": ["dining-card"], "usage_pct": 101}, 422),
    ],
)
async def test_fit_rejects_bad_candidates_and_input(
    world: World, body: dict[str, Any], status: int
) -> None:
    resp = await world.post("fit", body)
    assert resp.status_code == status, resp.text


async def test_unverified_candidate_is_named(world: World) -> None:
    resp = await world.post("fit", {"card_slugs": ["dining-card", "draft-card"]})
    assert resp.status_code == 422
    assert "draft-card" in resp.json()["detail"]


async def test_member_scoping(world: World) -> None:
    # Sam: only Sam's card and Sam's spending ($200 dining).
    body = (
        await world.post(
            "fit",
            {"card_slugs": ["dining-card"], "member_id": str(world.sam), "basis": "logged"},
        )
    ).json()
    assert body["member"]["name"] == "Sam"
    assert body["spend_cents"] == 20_000
    assert body["results"][0]["marginal_rewards_cents"] == 500  # 200 x 2 x 1.25
    # Another user's member is "not found" for every endpoint.
    other = str(world.bob_member)
    assert (
        await world.post("fit", {"card_slugs": ["dining-card"], "member_id": other})
    ).status_code == 404
    assert (await world.post("what-if", {"member_id": other})).status_code == 404
    assert (await world.get("ecosystem", member_id=other)).status_code == 404
    # Bob can't remove Alice's card.
    resp = await world.post(
        "what-if", {"remove_user_card_ids": [str(world.wallet["flat-card"])]}, who="bob"
    )
    assert resp.status_code == 422
    # Nor can Alice remove Sam's card while looking at her own wallet.
    resp = await world.post(
        "what-if", {"remove_user_card_ids": [str(world.wallet["premium-card"])]}
    )
    assert resp.status_code == 422


async def test_what_if_add_and_remove(world: World, session: AsyncSession) -> None:
    resp = await world.post(
        "what-if",
        {
            "add_card_slugs": ["dining-card"],
            "remove_user_card_ids": [str(world.wallet["flat-card"])],
            "basis": "logged",
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    wallet = await load_wallet(session, world.alice)
    ctx = await load_context(session, world.alice)
    engine_txs = await _engine_txs(session, world)
    terms = await load_card_terms(session, [world.cards["dining-card"].id])
    expected = what_if(
        [w for w in wallet if w.member_id == str(world.me)],
        ctx,
        TODAY,
        transactions=engine_txs,
        added=list(terms.values()),
        removed=[str(world.wallet["flat-card"])],
        household=[w for w in wallet if w.member_id != str(world.me)],
        member_id=str(world.me),
    )
    assert body["before"]["rewards_cents"] == cents(expected.before.rewards_cents)
    assert body["after"]["rewards_cents"] == cents(expected.after.rewards_cents)
    assert body["delta"]["net_cents"] == cents(expected.net_delta_cents)
    assert body["delta"]["fees_cents"] == 9500
    statuses = {c["slug"]: c["status"] for c in body["cards"]}
    assert statuses == {"flat-card": "removed", "cash-card": "kept", "dining-card": "added"}
    assert body["overlap_pct"] == str(expected.overlap_pct)
    assert body["reasons"][0].startswith("Yearly rewards")


async def test_little_logged_spending_blends_in_typical_spending(world: World) -> None:
    # Alice's first purchase was 50 days ago: 51 days counting today, 51/90 of the values.
    body = (await world.post("fit", {"card_slugs": ["dining-card"]})).json()
    basis = body["spending_basis"]
    assert body["spending_source"] == basis["source"] == "blended"
    assert (basis["logged_days"], basis["logged_weight_pct"]) == (51, "56.67")
    assert basis["full_confidence_days"] == 90
    assert basis["typical_source"].startswith("U.S. BLS Consumer Expenditure Surveys")
    logged = (await world.post("fit", {"card_slugs": ["dining-card"], "basis": "logged"})).json()
    # Typical dining and the rest add value the 50 logged days alone don't show.
    assert (
        body["results"][0]["marginal_rewards_cents"]
        > logged["results"][0]["marginal_rewards_cents"]
    )
    # The what-if uses the same basis.
    what = (await world.post("what-if", {"add_card_slugs": ["dining-card"]})).json()
    assert what["spending_basis"]["source"] == "blended"


async def test_rates_compare_each_category_with_your_best_card(world: World) -> None:
    body = (
        await world.post("fit", {"card_slugs": ["dining-card", "premium-card"], "basis": "logged"})
    ).json()
    first, second = body["results"]
    # The same categories, in the same order, for both cards.
    assert [r["category"]["slug"] for r in first["rates"]] == [
        r["category"]["slug"] for r in second["rates"]
    ]
    dining = next(r for r in first["rates"] if r["category"]["slug"] == "dining")
    assert dining["candidate"]["cents_per_dollar"] == "3.75"
    assert dining["candidate"]["multiplier"] == "3"
    assert dining["candidate"]["user_card_id"] is None
    assert dining["candidate"]["kind"] == "category"
    assert dining["your_best"]["name"] == "Cash Card"  # ties Flat Card at 1.25; by name
    assert dining["your_best"]["cents_per_dollar"] == "1.25"
    assert dining["your_best"]["user_card_id"] == str(world.wallet["cash-card"])
    assert (dining["edge_cents_per_dollar"], dining["verdict"]) == ("2.5", "better")
    # Reasons name categories, not slugs.
    assert dining["candidate"]["reasons"] == ["3x on Dining"]
    assert (dining["spend_cents"], dining["gain_cents"]) == (100_000, 2500)
    # Spending first: dining ($1,000), then groceries ($500).
    assert [r["category"]["slug"] for r in first["rates"][:2]] == ["dining", "groceries"]
    groceries = first["rates"][1]
    assert (groceries["verdict"], groceries["gain_cents"]) == ("same", 0)
    overlap = first["rate_overlap"]
    assert overlap["better"] == 1
    assert overlap["better"] + overlap["same"] + overlap["worse"] == len(first["rates"])
    # premium-card: 1x Test Points, the same as your cards everywhere.
    assert second["rate_overlap"]["better"] == 0
    assert second["rate_overlap"]["overlap_pct"] == "100.00"
    assert second["highlights"] == []


async def test_nothing_logged_uses_typical_spending(world: World) -> None:
    # Bob logged nothing: values come from typical spending, so the 3x dining card adds value.
    body = (await world.post("fit", {"card_slugs": ["dining-card"]}, who="bob")).json()
    assert body["spending_basis"]["source"] == "typical"
    assert body["spending_basis"]["logged_days"] == 0
    result = body["results"][0]
    assert result["marginal_rewards_cents"] > 0
    assert result["highlights"][0].startswith("Dining: 3.75¢ per $1 vs 1.25¢ on your Flat Card")


async def test_what_if_with_no_changes(world: World) -> None:
    body = (await world.post("what-if", {})).json()
    assert body["delta"] == {
        "rewards_cents": 0,
        "fees_cents": 0,
        "benefits_cents": 0,
        "net_cents": 0,
        "net_with_benefits_cents": 0,
    }
    assert body["overlap_pct"] == "100.00"


async def test_ecosystem_shows_household_pooling(world: World, session: AsyncSession) -> None:
    resp = await world.get("ecosystem")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    # Cash Card pools into Test Points thanks to Sam's Premium Card.
    [link] = body["links"]
    assert link["card"]["name"] == "Cash Card"
    assert link["household"] is True
    assert link["via"] == [
        {"id": str(world.wallet["premium-card"]), "name": "Premium Card", "member": "Sam"}
    ]
    assert link["into_program"] == {"slug": "test-points", "name": "Test Points"}
    assert [p["program"]["slug"] for p in body["programs"]] == ["test-points"]

    wallet = await load_wallet(session, world.alice)
    ctx = await load_context(session, world.alice)
    engine_txs = await _engine_txs(session, world)
    expected = ecosystem(
        [w for w in wallet if w.member_id == str(world.me)],
        ctx,
        TODAY,
        transactions=engine_txs,
        household=[w for w in wallet if w.member_id != str(world.me)],
    )
    assert body["rewards_cents"] == cents(expected.rewards_cents)
    assert body["pooling_value_cents"] == cents(expected.pooling_value_cents)


async def test_ecosystem_opportunity_uses_card_names(world: World) -> None:
    # Bob's Cash Card has no Premium Card anywhere in his household: an opportunity.
    body = (await world.get("ecosystem", who="bob")).json()
    assert body["links"] == []
    [opportunity] = body["opportunities"]
    assert opportunity["card"]["name"] == "Cash Card"
    assert opportunity["needs_any"] == [{"slug": "premium-card", "name": "Premium Card"}]
    assert opportunity["household_ok"] is True
    assert any("Adding Premium Card (yours or a household" in r for r in body["reasons"])
    cash = next(p for p in body["programs"] if p["program"]["slug"] == "test-cash")
    assert cash["household_sharing"]["scope"] == "household"
    assert cash["household_sharing"]["max_recipients"] == 1
    # Sam's view: Sam's card only; Test Points isn't researched for sharing.
    sam = (await world.get("ecosystem", member_id=str(world.sam))).json()
    assert sam["member"]["name"] == "Sam"
    assert [p["household_sharing"] for p in sam["programs"]] == [None]
