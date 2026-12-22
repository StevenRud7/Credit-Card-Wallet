"""Coverage: overlaps, gaps and redundant cards (coverage.py)."""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from decimal import Decimal

from app.domain.coverage import coverage
from app.domain.earn import CapLedger
from app.domain.types import Fee, PoolingRule
from tests.domain.builders import base, cap, card, ctx, rule, wallet_card

D = Decimal
ON = date(2026, 11, 15)
NAMES = {
    "dining": "Dining",
    "groceries": "Groceries",
    "gas": "Gas",
    "travel": "Travel",
    "airfare": "Airfare",
    "hotels": "Hotels",
}

# Golden-style wallet. Points ("pts") are worth 1.5c, cash 1c.
GOLD = card(
    rule("category", 4, category="dining"),
    rule("category", 4, category="groceries"),
    base(),
    slug="gold",
    program="pts",
    fees=(Fee(32500),),
)
# Cash back that pools into points while Gold is held: 3x dining, 1.5x everywhere else.
FREEDOM = card(
    rule("category", 3, category="dining"),
    base("1.5"),
    pooling=(PoolingRule("pts", frozenset({"gold"})),),
    slug="freedom",
)
FLAT = card(base("1.5"), slug="flat", program="pts")
TRAVEL = card(rule("category", 2, category="airfare"), base(), slug="travel", program="pts")
HOTEL = card(rule("category", 2, category="hotels"), base(), slug="hotel", fees=(Fee(9500),))


def test_golden_wallet() -> None:
    wallet = [
        wallet_card(GOLD, "G"),
        wallet_card(FREEDOM, "F"),
        wallet_card(FLAT, "D"),
        wallet_card(TRAVEL, "T"),
        wallet_card(HOTEL, "H"),
    ]
    spend = {"dining": 600000, "groceries": 500000, "gas": 200000, "airfare": 100000}
    result = coverage(
        wallet,
        replace(ctx(), names=NAMES),
        ON,
        ["dining", "groceries", "gas", "travel", "airfare", "hotels"],
        spend=spend,
    )
    rows = {r.category: r for r in result.categories}
    # Most spend first, then the order given.
    assert [r.category for r in result.categories] == [
        "dining",
        "groceries",
        "gas",
        "airfare",
        "travel",
        "hotels",
    ]

    def cpd(category: str) -> dict[str, Decimal]:
        return {c.user_card_id: c.cents_per_dollar for c in rows[category].cards}

    # Dining: Gold 4x x 1.5c = 6c; Freedom 3x pooled into points x 1.5c = 4.5c; Flat
    # 1.5x x 1.5c = 2.25c; Travel 1x x 1.5c = 1.5c; Hotel 1x cash = 1c.
    assert cpd("dining") == {"G": 6, "F": D("4.5"), "D": D("2.25"), "T": D("1.5"), "H": 1}
    dining = rows["dining"]
    assert dining.leaders == ("G",)
    assert dining.runner_up is not None
    assert dining.runner_up.user_card_id == "F"
    assert not dining.overlap
    assert not dining.gap
    # 6 - 4.5 = 1.5c per $1; on $6,000: 6000 x 1.5 = 9,000c.
    assert dining.gain_cents_per_dollar == D("1.5")
    assert dining.gain_cents == 9000
    # Groceries: Gold 6c vs Freedom's pooled base 1.5 x 1.5 = 2.25c (Flat ties it at
    # 2.25c; "Flat" sorts first): 3.75c per $1, on $5,000 = 18,750c.
    assert rows["groceries"].gain_cents_per_dollar == D("3.75")
    assert rows["groceries"].gain_cents == 18750
    # Gas: Flat and Freedom both earn 2.25c from their base rate: an overlap, and good
    # cover from catch-all cards (2.25c >= 1.5c), not a gap.
    gas = rows["gas"]
    assert gas.leaders == ("D", "F")
    assert gas.overlap
    assert not gas.gap
    assert all(c.base_only for c in gas.cards[:2])
    assert gas.gain_cents_per_dollar == 0
    # Airfare (a child of travel): Travel 2x x 1.5c = 3c vs 2.25c: 0.75c, on $1,000 = 750c.
    assert rows["airfare"].leaders == ("T",)
    assert rows["airfare"].gain_cents == 750
    assert not rows["airfare"].gap
    # Hotels: Hotel's 2x cash is 2c, under the 2.25c base of Flat and Freedom.
    assert rows["hotels"].leaders == ("D", "F")

    assert result.top == ("dining", "groceries", "gas", "airfare")
    assert result.overlaps == ("gas", "travel", "hotels")
    # Every category's best is at least 2.25c per $1: no gaps.
    assert result.gaps == ()
    assert [(r.user_card_id, r.annual_fee_cents) for r in result.redundant] == [("H", 9500)]
    assert result.reasons == (
        "Dining: use Gold (6¢ per $1), $90 a year more than Freedom",
        "Groceries: use Gold (6¢ per $1), $187.50 a year more than Flat",
        "Gas: use Flat (2.25¢ per $1)",
        "Airfare: use Travel (3¢ per $1), $7.50 a year more than Flat",
        "Flat and Freedom overlap on Gas, Travel and Hotels",
        "Hotel isn't your best card in any category and costs $95 a year: "
        "check that its perks are worth it",
    )


def test_near_ties_count_as_overlap_within_five_hundredths() -> None:
    a = card(base(2), slug="a")
    close = card(base("1.96"), slug="close")
    far = card(base("1.94"), slug="far")
    near = coverage([wallet_card(a, "A"), wallet_card(close, "C")], ctx(), ON, ["gas"])
    assert near.categories[0].overlap
    apart = coverage([wallet_card(a, "A"), wallet_card(far, "F")], ctx(), ON, ["gas"])
    assert not apart.categories[0].overlap
    assert apart.categories[0].gain_cents_per_dollar == D("0.06")
    # No spend given: nothing is "top", and the far card leads nothing.
    assert apart.top == ()
    assert [r.user_card_id for r in apart.redundant] == ["F"]


def test_gaps_are_rates_under_the_threshold_not_catch_all_cards() -> None:
    low = card(rule("category", "1.25", category="gas"), base(1), slug="low")
    good = card(rule("category", 3, category="gas"), base(1), slug="good")
    flat2 = card(base(2), slug="flat2")
    one = card(base(1), slug="one")
    # A 1.25x bonus is still under 1.5c: a gap.
    assert coverage([wallet_card(low, "L")], ctx(), ON, ["gas"]).categories[0].gap
    assert not coverage([wallet_card(good, "G")], ctx(), ON, ["gas"]).categories[0].gap
    # 2% everywhere covers gas (via a catch-all card); 1% everywhere doesn't.
    (flat_row,) = coverage([wallet_card(flat2, "F")], ctx(), ON, ["gas"]).categories
    assert not flat_row.gap
    assert flat_row.cards[0].base_only
    weak = coverage([wallet_card(one, "O")], ctx(), ON, ["gas", "dining"])
    assert weak.gaps == ("gas", "dining")
    assert weak.reasons == ("Gaps: none of your cards earns 1.5¢ per $1 or more on gas and dining",)


def test_caps_used_so_far_lower_the_value() -> None:
    capped = card(
        rule("category", 5, category="groceries", cap_group="q"),
        base(),
        caps=(cap("q", 1500),),
        slug="capped",
    )
    w = wallet_card(capped, "C")
    fresh = coverage([w], ctx(), ON, ["groceries"])
    assert fresh.categories[0].cards[0].cents_per_dollar == 5
    # $1,450 of the $1,500 quarterly cap used: $50 at 5x + $50 at 1x = 300c on $100.
    ledger = CapLedger({("C", "q", date(2026, 10, 1)): 145000})
    used = coverage([w], ctx(), ON, ["groceries"], ledger=ledger)
    assert used.categories[0].cards[0].cents_per_dollar == 3
    # The ledger itself is not changed.
    assert ledger.used(("C", "q", date(2026, 10, 1))) == 145000


def test_household_cards_only_unlock_pooling() -> None:
    mine = wallet_card(FREEDOM, "F", member_id="me")
    theirs = wallet_card(replace(GOLD, pooling=()), "G", member_id="them")
    household_freedom = replace(FREEDOM, pooling=(PoolingRule("pts", frozenset({"gold"}), True),))
    shared = coverage(
        [replace(mine, card=household_freedom)], ctx(), ON, ["dining"], household=[theirs]
    )
    (row,) = shared.categories
    assert [c.user_card_id for c in row.cards] == ["F"]
    assert row.cards[0].cents_per_dollar == D("4.5")  # 3x pooled at 1.5c
    alone = coverage([mine], ctx(), ON, ["dining"], household=[theirs])
    assert alone.categories[0].cards[0].cents_per_dollar == 3  # same-member pooling only


def test_closed_cards_and_empty_wallets() -> None:
    closed = wallet_card(GOLD, "G", closed_on=date(2026, 1, 1))
    result = coverage([closed], ctx(), ON, ["dining", "gas"], spend={"gas": 100})
    assert all(r.cards == () and r.gap and r.leaders == () for r in result.categories)
    assert result.redundant == ()
    assert result.reasons == ()
    assert result.top == ("gas",)
