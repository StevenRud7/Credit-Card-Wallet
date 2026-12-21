"""GET /rewards/coverage on Postgres: sign-in, member scoping, and the engine's values.

Uses the recommendations test world (see test_recommendations.py): Alice's primary member
holds Flat Card (1x Test Points at 1.25c) and Cash Card (1% cash, pooled into Test Points
through her partner Sam's Premium Card); she spent $1,000 on dining and $500 on groceries
in the last 12 months. Bob holds both cards without a Premium Card.
"""

from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.coverage import coverage
from app.services.dashboard import cents
from app.services.rewards import score_user
from tests.db import test_recommendations as recs
from tests.db.test_recommendations import TODAY, World

# The recommendations test world (a fixture).
world = recs.world

pytestmark = pytest.mark.db


async def _get(w: World, who: str = "alice", **params: str) -> Any:
    return await w.client.get(
        "/api/v1/rewards/coverage", params=params, headers={"X-Test-User": who}
    )


async def test_requires_sign_in(world: World) -> None:
    assert (await _get(world, who="")).status_code == 401


async def test_overlap_and_gaps_with_household_pooling(world: World) -> None:
    resp = await _get(world)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["member"]["name"] == "alice"
    assert (body["overlap_tolerance"], body["gap_threshold"]) == ("0.05", "1.5")
    assert {c["name"] for c in body["cards"]} == {"Flat Card", "Cash Card"}
    flat = next(c for c in body["cards"] if c["name"] == "Flat Card")
    assert flat["issuer"] == "Test Bank"
    assert flat["network"] == "Visa"
    assert "last4" not in flat
    # Most spending first.
    assert [c["category"]["slug"] for c in body["categories"]] == ["dining", "groceries"]
    dining = body["categories"][0]
    assert dining["category"]["name"] == "Dining"
    assert dining["spend_cents"] == 100_000
    # Flat: 1x x 1.25c. Cash: 1% cash pooled into Test Points via Sam's card: 1x x 1.25c.
    assert {c["name"]: c["cents_per_dollar"] for c in dining["cards"]} == {
        "Flat Card": "1.25",
        "Cash Card": "1.25",
    }
    assert dining["overlap"]
    assert dining["gap"]
    assert len(dining["leaders"]) == 2
    assert dining["gain_cents"] == 0
    assert body["top"] == ["dining", "groceries"]
    assert body["overlaps"] == ["dining", "groceries"]
    assert body["gaps"] == ["dining", "groceries"]
    assert body["redundant"] == []
    assert "Cash Card and Flat Card overlap on Dining and Groceries" in body["reasons"]
    assert len(body["disclaimers"]) == 2


async def test_values_match_the_engine(world: World, session: AsyncSession) -> None:
    body = (await _get(world)).json()
    scored = await score_user(session, world.alice, TODAY)
    me = str(world.me)
    expected = coverage(
        [w for w in scored.wallet if w.member_id == me],
        scored.ctx,
        TODAY,
        ["dining", "groceries"],
        spend={"dining": 100_000, "groceries": 50_000},
        ledger=scored.ledger,
        household=[w for w in scored.wallet if w.member_id != me],
    )
    for got, want in zip(body["categories"], expected.categories, strict=True):
        assert got["category"]["slug"] == want.category
        assert got["gain_cents"] == cents(want.gain_cents)
        assert got["leaders"] == list(want.leaders)
        assert [c["user_card_id"] for c in got["cards"]] == [c.user_card_id for c in want.cards]
    assert body["reasons"] == list(expected.reasons)


async def test_member_scoping(world: World) -> None:
    # Sam: only Sam's card and Sam's spending ($200 dining).
    sam = (await _get(world, member_id=str(world.sam))).json()
    assert sam["member"]["name"] == "Sam"
    assert [c["name"] for c in sam["cards"]] == ["Premium Card"]
    dining = next(c for c in sam["categories"] if c["category"]["slug"] == "dining")
    assert dining["spend_cents"] == 20_000
    assert [c["name"] for c in dining["cards"]] == ["Premium Card"]
    # Another user's member is "not found".
    assert (await _get(world, member_id=str(world.bob_member))).status_code == 404
    # Bob: no Premium Card anywhere, so Cash Card earns 1c and never leads; no fee.
    bob = (await _get(world, who="bob")).json()
    assert [r["name"] for r in bob["redundant"]] == ["Cash Card"]
    assert bob["redundant"][0]["annual_fee_cents"] == 0
    assert all(c["spend_cents"] == 0 for c in bob["categories"])
    assert any("isn't your best card in any category" in r for r in bob["reasons"])
