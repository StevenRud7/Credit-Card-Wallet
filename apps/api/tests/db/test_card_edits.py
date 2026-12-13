"""Personal card edits on Postgres: they change only the user's own card, persist, and
never touch the shared catalog or another user."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import CapGroup, Card, CardFee, Category, EarnRule, RotatingCalendar, User, UserCard
from app.models.enums import BaseOrBonus, CapPeriod, DataStatus, EarnMatchType
from app.services.card_edits import CardEditsService
from app.services.dev_seed import seed_dev_user
from app.services.engine_loader import load_wallet
from app.services.rewards import score_user
from app.services.wallet import WalletError
from tests.db.conftest import Catalog, make_catalog, make_user

TODAY = datetime.now(UTC).date()
YEAR, QUARTER = TODAY.year, (TODAY.month - 1) // 3 + 1
LONG_AGO = date(2000, 1, 1)


async def _card(session: AsyncSession, cat: Catalog, slug: str) -> Card:
    card = Card(
        slug=slug,
        name=slug.replace("-", " ").title(),
        issuer_id=cat.card.issuer_id,
        network_id=cat.card.network_id,
        program_id=cat.program.id,
        color="#123456",
        data_status=DataStatus.VERIFIED,
        last_verified_on=LONG_AGO,
    )
    session.add(card)
    await session.flush()
    session.add(CardFee(card_id=card.id, annual_fee_cents=0, valid_from=LONG_AGO))
    return card


def _rule(card: Card, match: EarnMatchType, mult: str, **extra: object) -> EarnRule:
    return EarnRule(
        card_id=card.id,
        base_or_bonus=BaseOrBonus.BASE if match is EarnMatchType.BASE else BaseOrBonus.BONUS,
        multiplier=Decimal(mult),
        match_type=match,
        valid_from=LONG_AGO,
        **extra,
    )


@pytest.fixture
async def client(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[httpx.AsyncClient]:
    cat = await make_catalog(session)
    session.add_all(
        [Category(slug="groceries", name="Groceries"), Category(slug="gas", name="Gas")]
    )
    plain = await _card(session, cat, "plain-card")
    session.add_all(
        [
            _rule(plain, EarnMatchType.CATEGORY, "3", category_id=cat.category.id),
            _rule(plain, EarnMatchType.BASE, "1"),
        ]
    )
    rot = await _card(session, cat, "rotating-card")
    cap = CapGroup(
        card_id=rot.id,
        key="q",
        cap_amount_cents=150000,
        period=CapPeriod.QUARTER,
        rate_after_cap=Decimal(1),
        valid_from=LONG_AGO,
    )
    session.add(cap)
    await session.flush()
    session.add_all(
        [
            _rule(rot, EarnMatchType.ROTATING, "5", cap_group_id=cap.id, requires_activation=True),
            _rule(rot, EarnMatchType.BASE, "1"),
            RotatingCalendar(
                card_id=rot.id,
                year=YEAR,
                quarter=QUARTER,
                category_ids=[cat.category.id],
                merchant_ids=[],
            ),
        ]
    )
    await session.commit()
    await seed_dev_user(session)
    app = app_factory(auth_mode="dev_local")
    app.state.sessionmaker = sessionmaker
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


async def _add(client: httpx.AsyncClient, slug: str) -> str:
    resp = await client.post(
        "/api/v1/wallet/cards", json={"card_slug": slug, "opened_on": "2024-01-01"}
    )
    assert resp.status_code == 201, resp.text
    card_id: str = resp.json()["id"]
    return card_id


async def _spend(client: httpx.AsyncClient, card_id: str, category: str, cents: int) -> None:
    resp = await client.post(
        "/api/v1/transactions",
        json={
            "occurred_on": TODAY.isoformat(),
            "amount_cents": cents,
            "merchant_text": f"Shop {category}",
            "category_slug": category,
            "user_card_id": card_id,
        },
    )
    assert resp.status_code == 201, resp.text


async def _earned(session: AsyncSession) -> list[Decimal]:
    user_id = (
        await session.execute(select(User.id).where(User.is_dev_local_user.is_(True)))
    ).scalar_one()
    scored = await score_user(session, user_id, TODAY)
    return [t.earned_cents for t in scored.report.transactions]


async def test_hide_and_add_rules_change_only_your_card(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    card_id = await _add(client, "plain-card")
    terms = (await client.get(f"/api/v1/wallet/cards/{card_id}/terms")).json()
    assert terms["customized"] is False
    dining = next(r for r in terms["catalog_rules"] if r["match_type"] == "category")
    assert (dining["category"]["slug"], dining["multiplier"], dining["hidden"]) == (
        "dining",
        "3",
        False,
    )
    catalog_rows = (await session.execute(select(func.count()).select_from(EarnRule))).scalar_one()

    hidden = await client.put(f"/api/v1/wallet/cards/{card_id}/terms/hidden/{dining['id']}")
    assert hidden.status_code == 200
    assert next(r for r in hidden.json()["catalog_rules"] if r["id"] == dining["id"])["hidden"]
    added = await client.post(
        f"/api/v1/wallet/cards/{card_id}/terms/rules",
        json={
            "match_type": "category",
            "category_slug": "groceries",
            "multiplier": "4",
            "cap_amount_cents": 10000,
            "cap_period": "month",
            "note": "My card's grocery bonus",
        },
    )
    assert added.status_code == 200, added.text
    mine = added.json()["your_rules"]
    assert [(r["category"]["slug"], r["multiplier"], r["cap"]["amount_cents"]) for r in mine] == [
        ("groceries", "4", 10000)
    ]
    assert added.json()["customized"] is True
    wallet = (await client.get("/api/v1/wallet/cards")).json()["cards"]
    assert wallet[0]["customized"] is True

    # Before any spending, the full cap is open.
    best = (
        await client.get("/api/v1/rewards/best-card?category=groceries&amount_cents=100")
    ).json()
    assert best["rankings"][0]["reasons"][0] == "4x on Groceries (your edit)"

    await _spend(client, card_id, "dining", 10000)
    await _spend(client, card_id, "groceries", 20000)
    # Points at 1.25 cents: dining back to 1x = 125; groceries $100 at 4x + $100 at 1x = 625.
    assert sorted(await _earned(session)) == [Decimal(125), Decimal(625)]

    # The shared catalog is untouched.
    after = (await session.execute(select(func.count()).select_from(EarnRule))).scalar_one()
    assert after == catalog_rows

    restored = await client.delete(f"/api/v1/wallet/cards/{card_id}/terms/hidden/{dining['id']}")
    assert not next(r for r in restored.json()["catalog_rules"] if r["id"] == dining["id"])[
        "hidden"
    ]
    removed = await client.delete(f"/api/v1/wallet/cards/{card_id}/terms/rules/{mine[0]['id']}")
    assert removed.json()["your_rules"] == []
    assert removed.json()["customized"] is False


async def test_your_rotating_quarter(client: httpx.AsyncClient, session: AsyncSession) -> None:
    plain = await _add(client, "plain-card")
    rot = await _add(client, "rotating-card")
    # A rotating program on a card the catalog doesn't list one for.
    set_ = await client.put(
        f"/api/v1/wallet/cards/{plain}/terms/rotating/{YEAR}/{QUARTER}",
        json={
            "category_slugs": ["gas"],
            "multiplier": "5",
            "cap_amount_cents": 50000,
            "requires_activation": True,
        },
    )
    assert set_.status_code == 200, set_.text
    quarter = set_.json()["quarters"][0]
    assert (quarter["yours"], quarter["multiplier"], quarter["cap_amount_cents"]) == (
        True,
        "5",
        50000,
    )
    card = next(
        c for c in (await client.get("/api/v1/wallet/cards")).json()["cards"] if c["id"] == plain
    )
    assert card["rotating"][0]["categories"] == ["Gas"]
    assert card["rotating"][0]["yours"] is True

    await _spend(client, plain, "gas", 10000)
    assert await _earned(session) == [Decimal(125)]  # not activated yet: 1x
    on = await client.put(f"/api/v1/wallet/cards/{plain}/activations/{YEAR}/{QUARTER}")
    assert on.status_code == 200, on.text
    assert await _earned(session) == [Decimal(625)]  # 5x once activated

    # Replace the catalog quarter on the rotating card: groceries instead of dining, 3x,
    # no activation needed, the card's usual cap.
    replaced = await client.put(
        f"/api/v1/wallet/cards/{rot}/terms/rotating/{YEAR}/{QUARTER}",
        json={"category_slugs": ["groceries"], "multiplier": "3", "requires_activation": False},
    )
    quarters = replaced.json()["quarters"]
    assert [(q["yours"], q["replaced"]) for q in quarters] == [(False, True), (True, False)]
    await _spend(client, rot, "groceries", 10000)
    await _spend(client, rot, "dining", 10000)
    assert sorted(await _earned(session)) == [Decimal(125), Decimal(375), Decimal(625)]

    gone = await client.delete(f"/api/v1/wallet/cards/{rot}/terms/rotating/{YEAR}/{QUARTER}")
    assert [q["yours"] for q in gone.json()["quarters"]] == [False]
    reset = await client.delete(f"/api/v1/wallet/cards/{plain}/terms")
    assert reset.json()["customized"] is False


async def test_validation(client: httpx.AsyncClient) -> None:
    plain = await _add(client, "plain-card")
    rot = await _add(client, "rotating-card")
    rules = f"/api/v1/wallet/cards/{plain}/terms/rules"
    for body, message in [
        ({"match_type": "merchant", "multiplier": "2"}, "merchant"),
        ({"match_type": "category", "category_slug": "nope", "multiplier": "2"}, "Unknown"),
        ({"match_type": "base", "multiplier": "abc"}, "isn't a number"),
        ({"match_type": "base", "multiplier": "101"}, "between 0 and 100"),
        ({"match_type": "base", "category_slug": "gas", "multiplier": "2"}, "all spend"),
        ({"match_type": "base", "multiplier": "2", "cap_amount_cents": 100}, "amount and a period"),
        (
            {
                "match_type": "base",
                "multiplier": "2",
                "valid_from": "2027-01-01",
                "valid_to": "2026-01-01",
            },
            "after the start",
        ),
    ]:
        resp = await client.post(rules, json=body)
        assert resp.status_code == 422, body
        assert message in resp.json()["detail"], resp.json()
    assert (
        await client.post(rules, json={"match_type": "rotating", "multiplier": "2"})
    ).status_code == 422
    quarter = f"/api/v1/wallet/cards/{plain}/terms/rotating/{YEAR}/5"
    assert (
        await client.put(quarter, json={"category_slugs": ["gas"], "multiplier": "5"})
    ).status_code == 422
    empty = f"/api/v1/wallet/cards/{plain}/terms/rotating/{YEAR}/1"
    assert (await client.put(empty, json={"multiplier": "5"})).status_code == 422
    # A rule from another card can't be hidden here.
    rot_rule = (await client.get(f"/api/v1/wallet/cards/{rot}/terms")).json()["catalog_rules"][0][
        "id"
    ]
    assert (
        await client.put(f"/api/v1/wallet/cards/{plain}/terms/hidden/{rot_rule}")
    ).status_code == 404
    missing = "00000000-0000-0000-0000-000000000000"
    assert (await client.get(f"/api/v1/wallet/cards/{missing}/terms")).status_code == 404
    assert (await client.delete(f"{rules}/{missing}")).status_code == 404


async def test_edits_are_private_to_the_user(
    client: httpx.AsyncClient, session: AsyncSession
) -> None:
    card_id = await _add(client, "plain-card")
    await client.post(
        f"/api/v1/wallet/cards/{card_id}/terms/rules",
        json={"match_type": "category", "category_slug": "gas", "multiplier": "9"},
    )
    other_id, other_member = await make_user(session, "Other")
    plain = (await session.execute(select(Card).where(Card.slug == "plain-card"))).scalar_one()
    session.add(
        UserCard(user_id=other_id, member_id=other_member, card_id=plain.id, opened_on=LONG_AGO)
    )
    await session.commit()

    other_wallet = await load_wallet(session, other_id)
    rules = other_wallet[0].card.earn_rules
    assert not any(r.user_defined for r in rules)
    assert len(rules) == 2  # the catalog's rules only
    # The other user can't read or edit the first user's card.
    with pytest.raises(WalletError):
        await CardEditsService(session, other_id).terms(__import__("uuid").UUID(card_id), TODAY)
    # And the first user's edit is still there (it persists).
    dev_id = (
        await session.execute(select(User.id).where(User.is_dev_local_user.is_(True)))
    ).scalar_one()
    mine = await load_wallet(session, dev_id)
    assert any(r.user_defined for r in mine[0].card.earn_rules)
