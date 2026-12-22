"""open-points adapter: event replay, mapping, ODbL licensing and crediting."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

from carddata.adapters.openpoints import replay
from carddata.catalog import load_drafts
from carddata.fetch import check_licenses
from carddata.importer import import_source
from carddata.notices import attributions, write_notices
from carddata.paths import DataPaths
from carddata.sources import SOURCES, LicenseId, detect_license
from tests.conftest import FIXTURES

OP = FIXTURES / "openpoints"


def test_odbl_license_is_detected_and_accepted() -> None:
    text = (OP / "LICENSE-DATA").read_text(encoding="utf-8")
    assert detect_license(text) is LicenseId.ODBL_1
    hashes = check_licenses(SOURCES["openpoints"], OP, None, accept_change=False)
    assert set(hashes) == {"LICENSE", "LICENSE-DATA"}


def test_replay_applies_dated_events_for_new_applicants() -> None:
    raw = json.loads((OP / "data/us/cards/chase/sapphire-preferred.json").read_text("utf-8"))
    initial, _ = replay(raw, date(2016, 7, 10))
    assert initial["earn"]["dining"]["points"] == 2
    state, applied = replay(raw, date(2026, 12, 12))
    assert state["earn"]["dining"]["points"] == 3
    assert state["offers"]["public"]["tiers"][0]["rewards"][0]["points"] == 75000
    assert applied
    assert all(e["audience"] in ("new", "all") for e in applied)
    # Events after "today" are not applied.
    _, early = replay(raw, date(2021, 1, 1))
    assert len(early) < len(applied)


def test_import_maps_cards_and_filters_business(paths: DataPaths) -> None:
    import_source("openpoints", paths)
    drafts = load_drafts(paths)
    assert not any("business" in slug for slug in drafts)
    _, csp = drafts["chase-sapphire-preferred"]
    snap = csp.upstream["openpoints"]
    assert snap.annual_fee_cents == 9500
    assert snap.fx_fee_bps == 0
    assert snap.base_multiplier == Decimal(1)
    targets = {t: e.multiplier for e in snap.earn for t in e.targets}
    assert targets["portal:travel_general"] == Decimal(5)
    assert targets["category:online_groceries"] == Decimal(3)
    assert snap.signup_bonus is not None
    assert snap.signup_bonus.reward is not None
    assert snap.signup_bonus.reward.points == 75000
    # Sources are plain issuer URLs, never Wayback or tracking links.
    assert snap.sources
    assert all("web.archive.org" not in s for s in snap.sources)

    _, gold = drafts["amex-gold"]
    caps = {e.targets[0]: (e.cap_cents, e.cap_period) for e in gold.upstream["openpoints"].earn}
    assert caps["category:dining"] == (5_000_000, "calendar_year")

    # Bilt cards: the alias links open-points' bilt/blue to our Column N.A. draft.
    _, blue = drafts["column-bilt-blue"]
    assert blue.issuer == "column"


def test_open_points_is_credited_with_its_requested_line(paths: DataPaths) -> None:
    write_notices(paths)
    credit = next(a for a in attributions(paths) if a.upstream_name == "open-points")
    assert credit.license == "Open Database License (ODbL) v1.0"
    assert "Data: open-points (ODbL)" in credit.notes
    notices = paths.notices_md.read_text(encoding="utf-8")
    assert "Data: open-points (ODbL)" in notices
    assert "Data: open-points (ODbL)" in paths.attribution_md.read_text(encoding="utf-8")
