"""import -> reconcile -> validate -> review -> build on fixture data."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

import pytest

from carddata import yamlio
from carddata.build import build, stale_cards
from carddata.catalog import load_catalog, load_drafts, write_card
from carddata.importer import import_source
from carddata.models import CardFile, DataStatus, Fee, MatchType
from carddata.notices import write_notices
from carddata.paths import DataPaths
from carddata.reconcile import reconcile
from carddata.review import ReviewError, promote, write_promotion
from carddata.validate import url_problem, validate

TODAY = date(2026, 12, 12)
CHASE_URL = "https://creditcards.chase.com/cash-back-credit-cards/freedom/flex"


def test_import_filters_matches_and_merges(imported: DataPaths) -> None:
    drafts = load_drafts(imported)
    # Business cards are filtered out of both sources.
    assert "affinity-fcu-business-first-visa" not in drafts
    assert not any("business" in slug for slug in drafts)
    # Same card in both sources lands on one draft (slug match).
    _, csp = drafts["chase-sapphire-preferred"]
    assert set(csp.upstream) == {"opencard", "benefits"}
    _, flex = drafts["chase-freedom-flex"]
    assert flex.program == "chase-ur-cash"
    assert flex.provenance["fees[0].annual_fee_cents"].source.startswith("opencard@")
    rotating = next(e for e in flex.earn if e.match.type is MatchType.ROTATING)
    assert rotating.requires_activation
    assert rotating.multiplier == Decimal(5)
    cap = next(c for c in flex.cap_groups if c.id == rotating.cap_group)
    assert cap.amount_cents == 150000
    # Credits come from the benefits dataset.
    assert flex.provenance["credits"].source.startswith("benefits@")


def test_direct_merchant_rates_are_reported_not_generalized(imported: DataPaths) -> None:
    # benefits lists "rideshare (direct): Lyft 5x"; that must NOT become 5x on all rideshare.
    _, csp = load_drafts(imported)["chase-sapphire-preferred"]
    snap = csp.upstream["benefits"]
    assert not any("category:rideshare" in e.targets for e in snap.earn)
    assert any("Lyft" in u and "merchant-specific" in u for u in snap.unmapped)


def test_drafts_never_contain_images_or_card_number_hints(imported: DataPaths) -> None:
    for path in imported.drafts.rglob("*.yaml"):
        text = path.read_text(encoding="utf-8")
        assert "bin_hints" not in text
        assert "card-art" not in text
        assert ".png" not in text


def test_duplicate_upstream_records_are_flagged(imported: DataPaths) -> None:
    drafts = load_drafts(imported)
    _, qs = drafts["capital-one-quicksilver"]
    assert any("possible duplicate" in n for n in qs.draft_notes)


def test_import_is_deterministic(imported: DataPaths) -> None:
    before = {p: p.read_text(encoding="utf-8") for p in imported.drafts.rglob("*.yaml")}
    import_source("benefits", imported)
    import_source("opencard", imported)
    after = {p: p.read_text(encoding="utf-8") for p in imported.drafts.rglob("*.yaml")}
    assert after == before


def test_reconcile_writes_review(imported: DataPaths) -> None:
    reviews = reconcile(imported)
    md = (imported.review / "REVIEW.md").read_text(encoding="utf-8")
    assert "# Card data review" in md
    assert "Valuations: ours vs. us-credit-card-benefits" in md
    data = json.loads((imported.review / "REVIEW.json").read_text(encoding="utf-8"))
    assert {r["slug"] for r in data} == {r.slug for r in reviews}
    # Chase cards are listed before other issuers.
    assert reviews[0].issuer == "chase"


def _ready(paths: DataPaths) -> None:
    write_notices(paths)


def test_validate_ok_after_import_and_notices(imported: DataPaths) -> None:
    _ready(imported)
    result = validate(imported, golden=True)
    assert result.ok, result.errors


def test_validate_requires_notices(imported: DataPaths) -> None:
    result = validate(imported, golden=False)
    assert any("THIRD_PARTY_NOTICES" in e for e in result.errors)


@pytest.mark.parametrize(
    "url",
    [
        "https://www.chase.com/card?utm_source=newsletter",
        "https://example.com/apply?ref=abc",
        "https://example.com/apply?aff_id=1",
        "https://www.bankrate.com/credit-cards/reviews/x",
    ],
)
def test_tracking_urls_are_rejected(url: str) -> None:
    assert url_problem(url)


def test_validate_rejects_tracking_url_in_any_file(imported: DataPaths) -> None:
    _ready(imported)
    path, card = load_drafts(imported)["chase-freedom-flex"]
    write_card(card.model_copy(update={"public_url": CHASE_URL + "?utm_medium=x"}), path)
    assert any("tracking" in e for e in validate(imported, golden=False).errors)


def test_validate_rejects_images(imported: DataPaths) -> None:
    _ready(imported)
    (imported.catalog / "logo.png").write_bytes(b"\x89PNG")
    assert any("image file" in e for e in validate(imported, golden=False).errors)


def test_validate_rejects_overlapping_fees_in_catalog(imported: DataPaths) -> None:
    _ready(imported)
    path, draft = load_drafts(imported)["chase-freedom-flex"]
    catalog = load_catalog(imported)
    result = promote(draft, None, catalog, [CHASE_URL], "Tester", TODAY)
    write_promotion(imported, result, path)
    card_path = imported.cards / "chase" / "chase-freedom-flex.yaml"
    card = load_catalog(imported).cards["chase-freedom-flex"]
    extra = Fee(annual_fee_cents=9500, valid_from=date(2026, 8, 1))
    write_card(card.model_copy(update={"fees": [*card.fees, extra]}), card_path)
    assert any(
        "overlapping effective dates for fee" in e for e in validate(imported, golden=False).errors
    )


def test_review_promotes_draft_to_verified_catalog_card(imported: DataPaths) -> None:
    _ready(imported)
    path, draft = load_drafts(imported)["chase-freedom-flex"]
    catalog = load_catalog(imported)
    with pytest.raises(ReviewError, match=r"chase\.com"):
        promote(draft, None, catalog, ["https://example.com/flex"], "Tester", TODAY)
    with pytest.raises(ReviewError, match="name"):
        promote(draft, None, catalog, [CHASE_URL], " ", TODAY)

    result = promote(draft, None, catalog, [CHASE_URL], "Tester", TODAY)
    write_promotion(imported, result, path)
    assert not path.exists()
    card = load_catalog(imported).cards["chase-freedom-flex"]
    assert card.data_status is DataStatus.VERIFIED
    assert card.last_verified_on == TODAY
    assert card.verified_by == "Tester"
    assert card.upstream == {}
    assert CHASE_URL in card.sources
    assert all(p.verified_on == TODAY for p in card.provenance.values())
    assert validate(imported, golden=False).ok

    out = build(imported)
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert [c["slug"] for c in payload["cards"]] == ["chase-freedom-flex"]
    assert {a["name"] for a in payload["attributions"]} == {
        "opencard-db",
        "open-points",
        "us-credit-card-benefits",
    }
    assert stale_cards(imported, None, today=TODAY) == []
    assert stale_cards(imported, None, today=date(2027, 2, 1))[0][0] == "chase-freedom-flex"


def test_reverification_keeps_history_and_logs_changes(imported: DataPaths) -> None:
    _ready(imported)
    path, draft = load_drafts(imported)["chase-freedom-flex"]
    first = promote(draft, None, load_catalog(imported), [CHASE_URL], "Tester", TODAY)
    write_promotion(imported, first, path)
    verified = load_catalog(imported).cards["chase-freedom-flex"]

    # Upstream later reports a $95 fee: re-import makes a new draft for review.
    later = date(2027, 3, 1)
    changed_fee = draft.fees[0].model_copy(update={"annual_fee_cents": 9500})
    proposal = draft.model_copy(update={"fees": [changed_fee]})
    second = promote(proposal, verified, load_catalog(imported), [CHASE_URL], "Tester", later)
    fees = sorted(second.card.fees, key=lambda f: f.valid_from)
    assert [(f.annual_fee_cents, f.valid_from, f.valid_to) for f in fees] == [
        (0, draft.fees[0].valid_from, later),
        (9500, later, None),
    ]
    assert any("fee changed" in e.summary for e in second.changelog)
    write_promotion(imported, second, None)
    log = yamlio.plain(yamlio.load(imported.changelog))
    assert log["entries"][-1]["card"] == "chase-freedom-flex"
    assert validate(imported, golden=False).ok


def test_card_file_rules() -> None:
    base = {"slug": "x-card", "name": "X", "issuer": "chase", "network": "visa", "color": "#123456"}
    CardFile.model_validate(base)
    with pytest.raises(ValueError, match="last_verified_on"):
        CardFile.model_validate(base | {"data_status": "verified", "sources": [CHASE_URL]})
    with pytest.raises(ValueError, match="https"):
        CardFile.model_validate(base | {"public_url": "http://chase.com"})
    with pytest.raises(ValueError, match="Extra inputs"):
        CardFile.model_validate(base | {"last4": "1234"})


def test_choice_rules_need_choice_options(imported: DataPaths) -> None:
    from carddata.models import ChangeFrequency, ChoiceOptions, Earn, EarnMatch
    from carddata.validate import check_card

    _, card = load_drafts(imported)["chase-freedom-flex"]
    catalog = load_catalog(imported)
    choice = Earn(match=EarnMatch(type=MatchType.CHOICE), multiplier=Decimal(3), valid_from=TODAY)
    missing = card.model_copy(update={"earn": [*card.earn, choice]})
    errors, _ = check_card(missing, catalog, {card.slug}, strict=True)
    assert any("needs choice_options" in e for e in errors)

    options = ChoiceOptions(
        categories=["dining", "no_such_category"], change_frequency=ChangeFrequency.MONTHLY
    )
    unknown = missing.model_copy(update={"choice_options": [options]})
    errors, _ = check_card(unknown, catalog, {card.slug}, strict=True)
    assert any("unknown category 'no_such_category'" in e for e in errors)


def test_real_card_golden_scenarios_match_the_catalog() -> None:
    """The real catalog passes, and a changed rate in a real-card scenario is caught."""
    from carddata.paths import data_paths
    from carddata.validate import Result, _check_golden_against_catalog, _check_real_card

    catalog = load_catalog(data_paths())
    result = Result()
    _check_golden_against_catalog(result, catalog)
    assert result.errors == []

    spec = {"earn": [{"type": "category", "category": "groceries", "multiplier": 5,
                      "cap_group": "supermarkets-25k"}]}  # fmt: skip
    problems = _check_real_card("x.yaml", "amex-gold", spec, catalog, TODAY)
    assert any("no longer has earn rule" in p for p in problems)
    assert _check_real_card("x.yaml", "no-such-card", {}, catalog, TODAY)
