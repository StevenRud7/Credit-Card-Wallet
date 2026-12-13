"""Community reports, admin moderation, the public changelog and card-holder notices.

Covers authorization (non-admins get 404), user isolation (another user's wallet card or
notice is "not found"), rate limits, idempotent repeats and the audit trail.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import HTTPConnection

from app.auth.base import CurrentUser
from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK
from app.models import (
    AuditEvent,
    Card,
    Category,
    DataChangelog,
    DataReport,
    Merchant,
    MerchantCardCoding,
    MerchantReport,
    Network,
    User,
    UserCard,
)
from app.models.enums import CodingStatus, DataStatus, MerchantConfidence, VerificationPriority
from app.repositories.wallet import UserCardRepository
from app.services.rate_limit import MemoryRateLimiter
from tests.db.conftest import make_catalog, make_user

TODAY = datetime.now(UTC).date()
ALL_USERS = {SKIP_USER_SCOPE_CHECK: True}


class HeaderAuth:
    """Test provider: the `X-Test-User` header names the caller."""

    name = "test"

    def __init__(self, users: dict[str, CurrentUser]) -> None:
        self.users = users

    async def authenticate(self, connection: HTTPConnection, session: Any) -> CurrentUser | None:
        return self.users.get(connection.headers.get("x-test-user", ""))


@dataclass
class World:
    client: httpx.AsyncClient
    users: dict[str, UUID]
    wallet: dict[str, UUID]  # user name -> their wallet card id
    card: Card
    other_card: Card
    draft_card: Card
    merchant: Merchant
    dining: Category
    groceries: Category

    def as_(self, name: str) -> dict[str, str]:
        return {"X-Test-User": name}


@pytest.fixture
async def world(
    app_factory: Callable[..., FastAPI],
    session: AsyncSession,
    sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[World]:
    cat = await make_catalog(session)
    card = cat.card
    card.data_status = DataStatus.VERIFIED
    card.last_verified_on = TODAY - timedelta(days=10)
    card.priority = VerificationPriority.TOP
    other = Card(
        slug="other-card",
        name="Other Card",
        issuer_id=card.issuer_id,
        network_id=card.network_id,
        program_id=cat.program.id,
        color="#123456",
        data_status=DataStatus.VERIFIED,
        last_verified_on=TODAY - timedelta(days=10),
    )
    draft = Card(
        slug="draft-card",
        name="Draft Card",
        issuer_id=card.issuer_id,
        network_id=card.network_id,
        program_id=cat.program.id,
        color="#654321",
    )
    groceries = Category(slug="groceries", name="Groceries")
    session.add_all([other, draft, groceries])
    await session.flush()
    merchant = Merchant(
        slug="costco",
        name="Costco",
        aliases=["costco wholesale"],
        default_category_id=groceries.id,
        confidence=MerchantConfidence.MEDIUM,
        source="curated",
    )
    session.add(merchant)
    users: dict[str, UUID] = {}
    wallet: dict[str, UUID] = {}
    current: dict[str, CurrentUser] = {}
    for name in ("alice", "bob", "carol", "dave", "admin"):
        user_id, member_id = await make_user(session, name)
        users[name] = user_id
        is_admin = name == "admin"
        if is_admin:
            row = await session.get(User, user_id)
            assert row is not None
            row.is_admin = True
        current[name] = CurrentUser(id=user_id, is_admin=is_admin)
        if name != "dave":
            uc = await UserCardRepository(session, user_id).add(
                UserCard(member_id=member_id, card_id=card.id, opened_on=date(2024, 1, 1))
            )
            wallet[name] = uc.id
    await session.commit()

    # Room for over-long fields, so length validation (422) is reached before the body cap.
    app = app_factory(auth_mode="dev_local", max_request_bytes=64 * 1024)
    app.state.sessionmaker = sessionmaker
    app.state.auth_provider = HeaderAuth(current)
    app.state.rate_limiter = MemoryRateLimiter()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield World(c, users, wallet, card, other, draft, merchant, cat.category, groceries)


async def report(w: World, who: str, **overrides: Any) -> httpx.Response:
    body = {
        "merchant_slug": "costco",
        "user_card_id": str(w.wallet.get(who, w.wallet["alice"])),
        "observed_category": "dining",
        "occurred_on": TODAY.isoformat(),
        "note": "Showed up as dining on my statement",
    } | overrides
    return await w.client.post("/api/v1/reports/merchant", json=body, headers=w.as_(who))


async def count(session: AsyncSession, model: Any) -> int:
    n = await session.scalar(select(func.count()).select_from(model), execution_options=ALL_USERS)
    return int(n or 0)


# ---- Merchant coding reports ----


async def test_merchant_report_is_created_then_updated_not_duplicated(
    world: World, session: AsyncSession
) -> None:
    first = await report(world, "alice")
    assert first.status_code == 201, first.text
    body = first.json()
    assert body["merchant"] == {"slug": "costco", "name": "Costco"}
    assert body["card"]["slug"] == "test-card"
    assert body["observed_category"]["slug"] == "dining"
    assert body["updated_existing"] is False
    assert body["status"] == "open"

    again = await report(world, "alice", observed_category="groceries", observed_multiplier="1.5")
    assert again.status_code == 200
    assert again.json()["id"] == body["id"]
    assert again.json()["updated_existing"] is True
    assert again.json()["observed_multiplier"] == "1.5"
    assert await count(session, MerchantReport) == 1


async def test_merchant_report_validates_everything(world: World) -> None:
    # Bob's wallet card is "not found" for Alice.
    theirs = await report(world, "alice", user_card_id=str(world.wallet["bob"]))
    assert theirs.status_code == 404
    assert (await report(world, "alice", merchant_slug="nowhere")).status_code == 422
    assert (await report(world, "alice", observed_category="nope")).status_code == 422
    assert (await report(world, "alice", merchant_slug="Bad Slug!")).status_code == 422
    future = (TODAY + timedelta(days=5)).isoformat()
    assert (await report(world, "alice", occurred_on=future)).status_code == 422
    assert (await report(world, "alice", observed_multiplier="0")).status_code == 422
    assert (await report(world, "alice", observed_multiplier="abc")).status_code == 422
    card_number = await report(world, "alice", note="paid with 4111 1111 1111 1111")
    assert card_number.status_code == 422
    assert "4111" not in card_number.text  # never echoed back
    assert (await report(world, "alice", note="x" * 501)).status_code == 422
    # Signed-out callers can't report.
    resp = await world.client.post("/api/v1/reports/merchant", json={})
    assert resp.status_code == 401


async def test_merchant_report_note_is_plain_text(world: World) -> None:
    note = "  <b>hi</b>" + chr(0x202E) + chr(0) + " there" + chr(9) * 2 + "friend  "
    resp = await report(world, "alice", note=note)
    assert resp.status_code == 201
    # Stored as typed text (escaped by the UI), minus control and bidi characters.
    assert resp.json()["note"] == "<b>hi</b> there friend"


async def test_merchant_reports_are_rate_limited(world: World) -> None:
    statuses = [(await report(world, "alice")).status_code for _ in range(21)]
    assert statuses[:20] == [201] + [200] * 19
    assert statuses[20] == 429
    # Per user: Bob is unaffected.
    assert (await report(world, "bob")).status_code == 201


# ---- Data reports ----


async def data_report(w: World, who: str = "alice", **overrides: Any) -> httpx.Response:
    body = {
        "entity_type": "card",
        "entity_slug": "test-card",
        "field": "annual fee",
        "message": "The annual fee went up this month.",
        "suggested_value": "$95",
        "source_url": "https://example.com/test-card",
    } | overrides
    return await w.client.post("/api/v1/reports/data", json=body, headers=w.as_(who))


async def test_data_reports_for_cards_and_merchants(world: World, session: AsyncSession) -> None:
    card = await data_report(world)
    assert card.status_code == 201, card.text
    assert card.json()["entity"] == {"slug": "test-card", "name": "Test Card"}
    merchant = await data_report(
        world, entity_type="merchant", entity_slug="costco", field=None, source_url=None
    )
    assert merchant.status_code == 201
    assert merchant.json()["entity_type"] == "merchant"
    assert await count(session, DataReport) == 2


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "ftp://example.com/x",
        "https://user:pass@example.com/",
        "https://exa mple.com/",
        "example.com/no-scheme",
        "https:///nohost",
    ],
)
async def test_data_report_source_must_be_a_plain_web_link(world: World, url: str) -> None:
    assert (await data_report(world, source_url=url)).status_code == 422


async def test_data_report_validation(world: World) -> None:
    assert (await data_report(world, entity_slug="missing")).status_code == 404
    assert (await data_report(world, entity_type="issuer")).status_code == 422
    assert (await data_report(world, message="")).status_code == 422
    assert (await data_report(world, message=" \t ")).status_code == 422
    assert (await data_report(world, message="x" * 2001)).status_code == 422
    assert (await data_report(world, source_url="https://e.com/" + "a" * 500)).status_code == 422
    assert (await data_report(world, suggested_value="1234567890123456")).status_code == 422


async def test_data_reports_are_rate_limited(world: World) -> None:
    statuses = [(await data_report(world)).status_code for _ in range(11)]
    assert statuses == [201] * 10 + [429]


# ---- Admin: authorization ----


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/v1/admin/merchant-reports"),
        ("GET", "/api/v1/admin/data-reports"),
        ("GET", "/api/v1/admin/card-data-status"),
        ("POST", "/api/v1/admin/merchant-reports/00000000-0000-0000-0000-000000000000/accept"),
        ("POST", "/api/v1/admin/merchant-reports/00000000-0000-0000-0000-000000000000/reject"),
        ("POST", "/api/v1/admin/data-reports/00000000-0000-0000-0000-000000000000/resolve"),
        ("POST", "/api/v1/admin/data-reports/00000000-0000-0000-0000-000000000000/dismiss"),
    ],
)
async def test_admin_endpoints_are_404_for_non_admins(world: World, method: str, path: str) -> None:
    resp = await world.client.request(method, path, json={}, headers=world.as_("alice"))
    assert resp.status_code == 404
    assert (await world.client.request(method, path, json={})).status_code == 401


# ---- Admin: merchant queue ----


async def test_threshold_surfaces_a_group_and_accepting_confirms_the_coding(
    world: World, session: AsyncSession
) -> None:
    alice = (await report(world, "alice")).json()["id"]
    await report(world, "bob")
    await report(world, "carol")
    # A different category from one person stays below the threshold (3).
    lone = await world.client.post(
        "/api/v1/reports/merchant",
        json={
            "merchant_slug": "costco",
            "user_card_id": str(world.wallet["admin"]),
            "observed_category": "groceries",
        },
        headers=world.as_("admin"),
    )
    assert lone.status_code == 201

    queue = await world.client.get("/api/v1/admin/merchant-reports", headers=world.as_("admin"))
    assert queue.status_code == 200
    data = queue.json()
    assert data["total"] == 4
    assert data["threshold"] == 3
    assert [r["surfaced"] for r in data["reports"]] == [True, True, True, False]
    assert data["reports"][0]["similar_open_reports"] == 3
    assert data["reports"][0]["merchant_default_category"]["slug"] == "groceries"
    assert "user_id" not in data["reports"][0]  # reporters stay anonymous
    surfaced = await world.client.get(
        "/api/v1/admin/merchant-reports?surfaced_only=true", headers=world.as_("admin")
    )
    assert surfaced.json()["total"] == 3

    accepted = await world.client.post(
        f"/api/v1/admin/merchant-reports/{alice}/accept",
        json={"note": "Matches several statements."},
        headers=world.as_("admin"),
    )
    assert accepted.status_code == 200, accepted.text
    result = accepted.json()
    assert result["resolved_reports"] == 3
    assert result["report"]["status"] == "accepted"
    assert result["report"]["confirmed_category"]["slug"] == "dining"
    assert result["coding"]["status"] == "confirmed"
    assert result["coding"]["report_count"] == 3
    assert result["coding"]["card"]["slug"] == "test-card"

    remaining = await world.client.get("/api/v1/admin/merchant-reports", headers=world.as_("admin"))
    assert remaining.json()["total"] == 1  # only the lone groceries report is open
    again = await world.client.post(
        f"/api/v1/admin/merchant-reports/{alice}/accept", json={}, headers=world.as_("admin")
    )
    assert again.status_code == 409

    # The public merchant view now shows the confirmed coding.
    detail = await world.client.get("/api/v1/catalog/merchants/costco")
    assert detail.status_code == 200
    body = detail.json()
    assert body["default_category"]["slug"] == "groceries"
    assert body["confidence"] == "medium"
    assert body["source"] == "curated"
    assert [(c["card"]["slug"], c["category"]["slug"]) for c in body["codings"]] == [
        ("test-card", "dining")
    ]
    events = (
        (
            await session.execute(
                select(AuditEvent).where(AuditEvent.event_type == "merchant_report_accepted")
            )
        )
        .scalars()
        .all()
    )
    assert len(events) == 1
    assert events[0].user_id == world.users["admin"]
    assert events[0].event_metadata["report_id"] == alice


async def test_a_new_confirmed_category_supersedes_the_old_one(
    world: World, session: AsyncSession
) -> None:
    first = (await report(world, "alice")).json()["id"]
    await world.client.post(
        f"/api/v1/admin/merchant-reports/{first}/accept", json={}, headers=world.as_("admin")
    )
    second = (await report(world, "bob", observed_category="groceries")).json()["id"]
    resp = await world.client.post(
        f"/api/v1/admin/merchant-reports/{second}/accept",
        json={"category": "groceries"},
        headers=world.as_("admin"),
    )
    assert resp.status_code == 200
    rows = (await session.execute(select(MerchantCardCoding))).scalars().all()
    assert sorted(r.status.value for r in rows) == ["confirmed", "rejected"]
    detail = (await world.client.get("/api/v1/catalog/merchants/costco")).json()
    assert [c["category"]["slug"] for c in detail["codings"]] == ["groceries"]


async def test_network_scope_and_unknown_override(world: World, session: AsyncSession) -> None:
    rid = (await report(world, "alice")).json()["id"]
    bad = await world.client.post(
        f"/api/v1/admin/merchant-reports/{rid}/accept",
        json={"category": "unknown"},
        headers=world.as_("admin"),
    )
    assert bad.status_code == 422
    ok = await world.client.post(
        f"/api/v1/admin/merchant-reports/{rid}/accept",
        json={"scope": "network"},
        headers=world.as_("admin"),
    )
    assert ok.status_code == 200
    assert ok.json()["coding"]["network"]["slug"] == "visa"
    assert ok.json()["coding"]["card"] is None
    coding = (await session.execute(select(MerchantCardCoding))).scalar_one()
    network = await session.get(Network, coding.network_id)
    assert network is not None
    assert network.slug == "visa"
    detail = (await world.client.get("/api/v1/catalog/merchants/costco")).json()
    assert detail["codings"][0]["network"]["name"] == "Visa"


async def test_reject_leaves_the_mapping_alone(world: World, session: AsyncSession) -> None:
    rid = (await report(world, "alice")).json()["id"]
    await report(world, "bob")
    resp = await world.client.post(
        f"/api/v1/admin/merchant-reports/{rid}/reject",
        json={"note": "Not enough detail."},
        headers=world.as_("admin"),
    )
    assert resp.status_code == 200
    assert resp.json()["resolved_reports"] == 1  # similar reports stay open by default
    assert resp.json()["report"]["moderator_notes"] == "Not enough detail."
    assert resp.json()["coding"] is None
    assert await count(session, MerchantCardCoding) == 0
    rejected = await world.client.get(
        "/api/v1/admin/merchant-reports?status=rejected", headers=world.as_("admin")
    )
    assert rejected.json()["total"] == 1
    # After moderation, the same user may report again (a new open report).
    assert (await report(world, "alice")).status_code == 201


async def test_admin_query_params_are_validated(world: World) -> None:
    for query in ("status=weird", "limit=0", "limit=500", "unknown=1", "merchant=Bad!"):
        resp = await world.client.get(
            f"/api/v1/admin/merchant-reports?{query}", headers=world.as_("admin")
        )
        assert resp.status_code == 422, query
    missing = await world.client.post(
        "/api/v1/admin/merchant-reports/00000000-0000-0000-0000-000000000000/accept",
        json={},
        headers=world.as_("admin"),
    )
    assert missing.status_code == 404


# ---- Admin: data queue ----


async def test_data_report_queue_resolve_and_dismiss(world: World, session: AsyncSession) -> None:
    one = (await data_report(world)).json()["id"]
    two = (await data_report(world, "bob", entity_type="merchant", entity_slug="costco")).json()[
        "id"
    ]
    queue = await world.client.get("/api/v1/admin/data-reports", headers=world.as_("admin"))
    assert queue.json()["total"] == 2
    cards_only = await world.client.get(
        "/api/v1/admin/data-reports?entity_type=card", headers=world.as_("admin")
    )
    assert [r["entity"]["slug"] for r in cards_only.json()["reports"]] == ["test-card"]

    resolved = await world.client.post(
        f"/api/v1/admin/data-reports/{one}/resolve",
        json={"note": "Fixed in card-data."},
        headers=world.as_("admin"),
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "accepted"
    assert resolved.json()["moderator_notes"] == "Fixed in card-data."
    assert resolved.json()["resolved_at"] is not None
    dismissed = await world.client.post(
        f"/api/v1/admin/data-reports/{two}/dismiss", json={}, headers=world.as_("admin")
    )
    assert dismissed.json()["status"] == "rejected"
    twice = await world.client.post(
        f"/api/v1/admin/data-reports/{two}/resolve", json={}, headers=world.as_("admin")
    )
    assert twice.status_code == 409
    all_ = await world.client.get(
        "/api/v1/admin/data-reports?status=all", headers=world.as_("admin")
    )
    assert all_.json()["total"] == 2
    types = (await session.execute(select(AuditEvent.event_type))).scalars().all()
    assert {"data_report_resolved", "data_report_dismissed"} <= set(types)


# ---- Admin: card data status (read-only) ----


async def test_card_data_status_flags_stale_top_priority_cards(world: World) -> None:
    await data_report(world)
    resp = await world.client.get("/api/v1/admin/card-data-status", headers=world.as_("admin"))
    assert resp.status_code == 200
    body = resp.json()
    by_slug = {c["slug"]: c for c in body["cards"]}
    top, normal, draft = by_slug["test-card"], by_slug["other-card"], by_slug["draft-card"]
    # Weekly for top priority: verified 10 days ago is 3 days overdue.
    assert (top["stale"], top["reverify_every_days"], top["days_overdue"]) == (True, 7, 3)
    assert top["open_data_reports"] == 1
    # Monthly otherwise.
    assert (normal["stale"], normal["reverify_every_days"]) == (False, 30)
    assert normal["due_on"] == (TODAY + timedelta(days=20)).isoformat()
    assert (draft["data_status"], draft["stale"], draft["due_on"]) == ("draft", False, None)
    assert body["cards"][0]["slug"] == "test-card"  # stale first
    assert body["stale_count"] == 1
    assert "carddata" in body["note"]
    only = await world.client.get(
        "/api/v1/admin/card-data-status?data_status=draft", headers=world.as_("admin")
    )
    assert [c["slug"] for c in only.json()["cards"]] == ["draft-card"]


# ---- Merchant view ----


async def test_merchant_view_without_codings_and_unknown(world: World) -> None:
    detail = await world.client.get("/api/v1/catalog/merchants/costco")
    assert detail.status_code == 200
    assert detail.json()["codings"] == []
    assert detail.json()["aliases"] == ["costco wholesale"]
    assert (await world.client.get("/api/v1/catalog/merchants/nope")).status_code == 404


# ---- Changelog and notices ----


async def add_changelog(session: AsyncSession, card: Card | None, on: date, summary: str) -> None:
    session.add(
        DataChangelog(
            changed_on=on,
            card_id=card.id if card else None,
            summary=summary,
            entry_key=f"{on}|{card.slug if card else ''}|{summary}"[:64],
        )
    )
    await session.commit()


async def test_public_changelog_hides_unpublished_cards(
    world: World, session: AsyncSession
) -> None:
    await add_changelog(session, world.card, TODAY, "dining rate changed: 3x -> 4x")
    await add_changelog(session, None, TODAY - timedelta(days=1), "New category: EV charging")
    await add_changelog(session, world.draft_card, TODAY, "draft card fee changed")
    resp = await world.client.get("/api/v1/changelog")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 2
    assert [e["summary"] for e in body["entries"]] == [
        "dining rate changed: 3x -> 4x",
        "New category: EV charging",
    ]
    assert body["entries"][0]["card"] == {"slug": "test-card", "name": "Test Card"}
    assert body["entries"][1]["card"] is None
    one_card = await world.client.get("/api/v1/changelog?card=test-card&limit=1")
    assert one_card.json()["total"] == 1
    assert (await world.client.get("/api/v1/changelog?limit=0")).status_code == 422


async def test_holders_get_notices_once_and_can_mark_them_read(
    world: World, session: AsyncSession
) -> None:
    await add_changelog(session, world.card, TODAY, "dining rate changed: 3x -> 4x")
    # Before the card was added to anyone's wallet: not a notice.
    await add_changelog(session, world.card, TODAY - timedelta(days=30), "old change")
    await add_changelog(session, world.other_card, TODAY, "not in Alice's wallet")

    first = await world.client.get("/api/v1/me/notices", headers=world.as_("alice"))
    assert first.status_code == 200
    body = first.json()
    assert body["unread_count"] == 1
    (notice,) = body["notices"]
    assert notice["summary"] == "dining rate changed: 3x -> 4x"
    assert notice["card"] == {"slug": "test-card", "name": "Test Card"}
    assert notice["changed_on"] == TODAY.isoformat()
    assert notice["read_at"] is None
    # Reading again doesn't duplicate.
    again = await world.client.get("/api/v1/me/notices", headers=world.as_("alice"))
    assert len(again.json()["notices"]) == 1

    # Dave holds no card; Bob can't touch Alice's notice.
    dave = await world.client.get("/api/v1/me/notices", headers=world.as_("dave"))
    assert dave.json() == {"unread_count": 0, "notices": []}
    stolen = await world.client.post(
        f"/api/v1/me/notices/{notice['id']}/read", headers=world.as_("bob")
    )
    assert stolen.status_code == 404

    read = await world.client.post(
        f"/api/v1/me/notices/{notice['id']}/read", headers=world.as_("alice")
    )
    assert read.json() == {"unread_count": 0}
    # Bob has his own copy, still unread; read-all clears it.
    bob = await world.client.get("/api/v1/me/notices", headers=world.as_("bob"))
    assert bob.json()["unread_count"] == 1
    cleared = await world.client.post("/api/v1/me/notices/read-all", headers=world.as_("bob"))
    assert cleared.json() == {"unread_count": 0}
    assert (await world.client.get("/api/v1/me/notices")).status_code == 401


async def test_closed_cards_get_no_new_notices(world: World, session: AsyncSession) -> None:
    from app.models.enums import UserCardStatus

    uc = await UserCardRepository(session, world.users["alice"]).get(world.wallet["alice"])
    assert uc is not None
    uc.status = UserCardStatus.CLOSED
    uc.closed_on = TODAY
    await session.commit()
    await add_changelog(session, world.card, TODAY, "dining rate changed")
    resp = await world.client.get("/api/v1/me/notices", headers=world.as_("alice"))
    assert resp.json()["notices"] == []


async def test_coding_status_values_are_stored(world: World, session: AsyncSession) -> None:
    rid = (await report(world, "alice")).json()["id"]
    await world.client.post(
        f"/api/v1/admin/merchant-reports/{rid}/accept", json={}, headers=world.as_("admin")
    )
    coding = (await session.execute(select(MerchantCardCoding))).scalar_one()
    assert coding.status is CodingStatus.CONFIRMED
