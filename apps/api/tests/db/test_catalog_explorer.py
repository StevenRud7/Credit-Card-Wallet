"""Card explorer details on GET /catalog/cards/{slug}: transfer partners (with card-specific
ratios), issuer rules that apply, product changes, point awards, points sharing; and
GET /catalog/cards sorting."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import date
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import (
    Card,
    CardFee,
    CardPointAward,
    DataSource,
    IssuerRule,
    PointPoolingRule,
    ProductChangePath,
    RewardProgram,
    TransferPartner,
)
from app.models.enums import (
    CardKind,
    CreditFrequency,
    DataSourceKind,
    DataStatus,
    IssuerRuleType,
    ProductChangeKind,
    ProgramKind,
    ResetBasis,
    RuleConfidence,
)
from tests.db.conftest import make_catalog

pytestmark = pytest.mark.db

LONG_AGO = date(2000, 1, 1)


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    premium = cat.card
    premium.data_status = DataStatus.VERIFIED
    premium.last_verified_on = LONG_AGO
    premium.name = "Premium Card"
    cat.program.household_sharing = {
        "allowed": True,
        "scope": "household",
        "fee_free": True,
        "max_recipients": 1,
        "conditions": "The member needs a card in the program.",
        "confidence": "official",
        "sources": ["https://example.com/share"],
        "last_reviewed_on": "2026-12-13",
    }
    cash = RewardProgram(slug="test-cash", name="Test Cash", kind=ProgramKind.CASH, default_cpp=1)
    airline = RewardProgram(
        slug="air-miles", name="Air Miles", kind=ProgramKind.MILES, default_cpp=Decimal("1.3")
    )
    hotel = RewardProgram(
        slug="hotel-points", name="Hotel Points", kind=ProgramKind.POINTS, default_cpp=1
    )
    session.add_all([cash, airline, hotel])
    await session.flush()

    def card(slug: str, name: str, program: RewardProgram, **extra: object) -> Card:
        values: dict[str, object] = {
            "data_status": DataStatus.VERIFIED,
            "last_verified_on": LONG_AGO,
            **extra,
        }
        return Card(
            slug=slug,
            name=name,
            issuer_id=premium.issuer_id,
            network_id=premium.network_id,
            program_id=program.id,
            color="#123456",
            **values,
        )

    reserve = card("reserve-card", "Reserve Card", cat.program)
    cashback = card("cash-card", "Cash Card", cash)
    draft = card(
        "draft-card", "Draft Card", cash, data_status=DataStatus.DRAFT, last_verified_on=None
    )
    session.add_all([reserve, cashback, draft])
    await session.flush()
    for c, fee in ((premium, 9500), (reserve, 55000), (cashback, 0)):
        session.add(CardFee(card_id=c.id, annual_fee_cents=fee, valid_from=LONG_AGO))
    source = DataSource(kind=DataSourceKind.ISSUER_PAGE, url="https://example.com/rules")
    session.add(source)
    await session.flush()
    session.add_all(
        [
            PointPoolingRule(
                card_id=cashback.id,
                pools_into_program_id=cat.program.id,
                requires_any_card_ids=[premium.id, reserve.id],
                household=True,
            ),
            TransferPartner(
                from_program_id=cat.program.id,
                to_program_id=airline.id,
                ratio_from=1,
                ratio_to=1,
                valid_from=LONG_AGO,
                sources=["https://example.com/partners"],
            ),
            # Hotel: 1:1 with the Reserve Card only, 4:3 with the Premium Card.
            TransferPartner(
                from_program_id=cat.program.id,
                to_program_id=hotel.id,
                ratio_from=1,
                ratio_to=1,
                requires_any_card_ids=[reserve.id],
                valid_from=LONG_AGO,
            ),
            TransferPartner(
                from_program_id=cat.program.id,
                to_program_id=hotel.id,
                ratio_from=4,
                ratio_to=3,
                requires_any_card_ids=[premium.id],
                valid_from=LONG_AGO,
                notes="Lower ratio",
            ),
            # Ended: never shown.
            TransferPartner(
                from_program_id=cat.program.id,
                to_program_id=cash.id,
                ratio_from=1,
                ratio_to=1,
                valid_from=LONG_AGO,
                valid_to=date(2001, 1, 1),
            ),
            IssuerRule(
                slug="bank-5-24",
                issuer_id=premium.issuer_id,
                name="Bank 5/24",
                rule_type=IssuerRuleType.MAX_NEW_ACCOUNTS_IN_WINDOW,
                params={"effect": "no_approval", "max_accounts": 4},
                scope={"all_issuer_cards": True, "card_kind": "personal"},
                confidence=RuleConfidence.WIDELY_REPORTED,
                source_ids=[source.id],
                explanation="Five new cards in 24 months.",
                data_status=DataStatus.VERIFIED,
            ),
            IssuerRule(
                slug="bank-reserve-only",
                issuer_id=premium.issuer_id,
                name="Reserve once",
                rule_type=IssuerRuleType.BONUS_ONCE_PER_LIFETIME,
                params={"effect": "no_bonus"},
                scope={"cards": ["reserve-card"]},
                confidence=RuleConfidence.OFFICIAL,
                explanation="Reserve bonus once.",
                data_status=DataStatus.VERIFIED,
            ),
            IssuerRule(
                slug="bank-business",
                issuer_id=premium.issuer_id,
                name="Business rule",
                rule_type=IssuerRuleType.CUSTOM,
                params={"effect": "no_approval"},
                scope={"all_issuer_cards": True, "card_kind": CardKind.BUSINESS.value},
                confidence=RuleConfidence.ANECDOTAL,
                explanation="Business only.",
                data_status=DataStatus.VERIFIED,
            ),
            IssuerRule(
                slug="bank-premium-family",
                issuer_id=premium.issuer_id,
                name="Premium family",
                rule_type=IssuerRuleType.NOT_WHILE_HOLDING,
                params={"effect": "no_approval"},
                scope={"cards": ["test-card", "reserve-card"]},
                confidence=RuleConfidence.ANECDOTAL,
                explanation="Not while holding one.",
                data_status=DataStatus.NEEDS_REVIEW,
            ),
            ProductChangePath(
                from_card_id=reserve.id,
                to_card_id=premium.id,
                kind=ProductChangeKind.DOWNGRADE,
                confidence=RuleConfidence.WIDELY_REPORTED,
                sources=["https://example.com/pc"],
            ),
            ProductChangePath(
                from_card_id=premium.id,
                to_card_id=draft.id,
                kind=ProductChangeKind.DOWNGRADE,
                notes="Draft target",
            ),
            CardPointAward(
                card_id=premium.id,
                key="anniversary",
                name="Anniversary points",
                program_id=cat.program.id,
                points=10000,
                frequency=CreditFrequency.ANNUAL,
                reset_basis=ResetBasis.CARDMEMBER_YEAR,
                valid_from=LONG_AGO,
            ),
        ]
    )
    await session.commit()
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http


async def test_card_detail_has_explorer_sections(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/catalog/cards/test-card")
    assert resp.status_code == 200, resp.text
    card = resp.json()["card"]

    partners = [
        (p["to_program"]["slug"], p["ratio_from"], p["ratio_to"], p["applies_to_this_card"])
        for p in card["transfer_partners"]
    ]
    assert partners == [
        ("air-miles", 1, 1, True),
        ("hotel-points", 4, 3, True),
        ("hotel-points", 1, 1, False),
    ]
    hotel_reserve = card["transfer_partners"][2]
    assert hotel_reserve["requires_any"] == ["Reserve Card"]

    rules = {r["slug"]: r for r in card["issuer_rules"]}
    assert set(rules) == {"bank-5-24", "bank-premium-family"}
    assert rules["bank-5-24"]["sources"] == ["https://example.com/rules"]
    assert rules["bank-5-24"]["confidence"] == "widely_reported"
    assert rules["bank-premium-family"]["verified"] is False

    changes = [
        (c["direction"], c["card"]["slug"], c["card"]["in_catalog"])
        for c in card["product_changes"]
    ]
    assert sorted(changes) == [("from", "reserve-card", True), ("to", "draft-card", False)]

    [award] = card["point_awards"]
    assert (award["points"], award["estimated_cents"]) == (10000, 12500)  # 10,000 x 1.25

    [sharing] = card["household_sharing"]
    assert sharing["program"]["slug"] == "test-points"
    assert sharing["sharing"]["scope"] == "household"


async def test_pooled_card_shows_partners_and_sharing_of_the_pooled_program(
    client: httpx.AsyncClient,
) -> None:
    card = (await client.get("/api/v1/catalog/cards/cash-card")).json()["card"]
    assert card["pooling"][0]["household"] is True
    # Its own program has no partners; the pooled program's are listed, none card-specific
    # to the Cash Card.
    assert {p["from_program"]["slug"] for p in card["transfer_partners"]} == {"test-points"}
    assert [p["applies_to_this_card"] for p in card["transfer_partners"]] == [True, False, False]
    assert [s["program"]["slug"] for s in card["household_sharing"]] == ["test-cash", "test-points"]
    assert card["household_sharing"][0]["sharing"] is None


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name", ["cash-card", "test-card", "reserve-card"]),
        ("fee_asc", ["cash-card", "test-card", "reserve-card"]),
        ("fee_desc", ["reserve-card", "test-card", "cash-card"]),
    ],
)
async def test_catalog_sorting(client: httpx.AsyncClient, sort: str, expected: list[str]) -> None:
    body = (await client.get("/api/v1/catalog/cards", params={"sort": sort})).json()
    assert [c["slug"] for c in body["cards"]] == expected
