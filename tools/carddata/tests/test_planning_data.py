"""Phase 2 card-data formats: issuer-rule params, household sharing, point awards, transfer
partners (incl. the open-points cross-check) and product-change paths."""

from __future__ import annotations

from datetime import date
from typing import Any

import pytest
from pydantic import ValidationError

from carddata import yamlio
from carddata.adapters.openpoints_transfers import compare, read_transfers
from carddata.catalog import load_catalog, load_drafts
from carddata.models import (
    CardFile,
    HouseholdSharing,
    IssuerRule,
    PointAward,
    ProductChangePath,
    TransferPartner,
    rule_card_slugs,
)
from carddata.paths import DataPaths
from carddata.review import promote
from carddata.validate import check_card, validate
from tests.conftest import FIXTURES

TODAY = date(2026, 12, 13)
SRC = ["https://example.org/source"]


def _rule(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "slug": "x-rule",
        "issuer": "chase",
        "name": "X",
        "rule_type": "max_new_accounts_in_window",
        "params": {
            "effect": "no_approval",
            "max_accounts": 4,
            "window": {"months": 24},
            "counts": {"issuers": "all"},
        },
        "scope": {"all_issuer_cards": True},
        "confidence": "widely_reported",
        "explanation": "x",
    }
    return base | overrides


def test_issuer_rule_params_are_checked_per_type() -> None:
    IssuerRule.model_validate(_rule())
    with pytest.raises(ValidationError, match="need params"):
        IssuerRule.model_validate(_rule(params={"effect": "no_approval", "max_accounts": 4}))
    with pytest.raises(ValidationError, match="window"):
        IssuerRule.model_validate(
            _rule(
                params={
                    "effect": "no_approval",
                    "max_accounts": 4,
                    "window": {"years": 2},
                    "counts": {},
                }
            )
        )
    with pytest.raises(ValidationError, match="RuleEffect"):
        IssuerRule.model_validate(
            _rule(rule_type="custom", params={"effect": "maybe"}, scope={"all_issuer_cards": True})
        )
    with pytest.raises(ValidationError, match="scope"):
        IssuerRule.model_validate(_rule(scope={}))
    with pytest.raises(ValidationError, match="this_card"):
        IssuerRule.model_validate(
            _rule(
                rule_type="not_while_holding",
                params={"effect": "no_approval", "on": "that_card"},
                scope={"cards": ["a"]},
            )
        )


def test_rule_card_slugs_collects_scope_on_and_counted_cards() -> None:
    rule = IssuerRule.model_validate(
        _rule(
            rule_type="bonus_cooldown_months",
            params={"effect": "no_bonus", "months": 24, "trigger": "bonus_received", "on": ["b"]},
            scope={"cards": ["a"]},
        )
    )
    assert rule_card_slugs(rule) == {"a", "b"}


def test_household_sharing_must_be_consistent() -> None:
    ok = {"confidence": "official", "sources": SRC, "last_reviewed_on": TODAY}
    HouseholdSharing.model_validate(ok | {"allowed": True, "scope": "household"})
    HouseholdSharing.model_validate(ok | {"allowed": False, "scope": "none"})
    HouseholdSharing.model_validate(
        ok | {"allowed": True, "scope": "anyone", "fee_free": False, "fee": "$5 per 1,000"}
    )
    with pytest.raises(ValidationError, match="allowed"):
        HouseholdSharing.model_validate(ok | {"allowed": True, "scope": "none"})
    with pytest.raises(ValidationError, match="fee"):
        HouseholdSharing.model_validate(
            ok | {"allowed": True, "scope": "anyone", "fee_free": False}
        )
    with pytest.raises(ValidationError):
        HouseholdSharing.model_validate(ok | {"allowed": True, "scope": "anyone", "sources": []})


def test_transfer_partners_and_paths_need_sources() -> None:
    with pytest.raises(ValidationError):
        TransferPartner.model_validate(
            {
                "from_program": "a",
                "to_program": "b",
                "ratio_from": 1,
                "ratio_to": 1,
                "valid_from": TODAY,
            }
        )
    with pytest.raises(ValidationError):
        ProductChangePath.model_validate(
            {"from_card": "a", "to_card": "b", "kind": "downgrade", "confidence": "anecdotal"}
        )


def _with_award(card: CardFile, **overrides: Any) -> CardFile:
    award = PointAward.model_validate(
        {
            "id": "anniversary-night",
            "name": "Anniversary night",
            "program": "marriott-bonvoy",
            "points": 35000,
            "reset_basis": "cardmember_year",
            "valid_from": TODAY,
        }
        | overrides
    )
    return card.model_copy(update={"point_awards": [*card.point_awards, award]})


def test_point_awards_are_checked(imported: DataPaths) -> None:
    catalog = load_catalog(imported)
    _, draft = load_drafts(imported)["chase-freedom-flex"]
    slugs = {draft.slug}
    assert not [
        p for p in check_card(_with_award(draft), catalog, slugs, strict=True)[0] if "award" in p
    ]
    errors, _ = check_card(_with_award(draft, program="nope"), catalog, slugs, strict=True)
    assert any("unknown program 'nope'" in e for e in errors)
    twice = _with_award(_with_award(draft), points=1)
    errors, _ = check_card(twice, catalog, slugs, strict=True)
    assert any("overlapping effective dates for point award" in e for e in errors)


def test_reverifying_adds_a_point_award_with_history(imported: DataPaths) -> None:
    catalog = load_catalog(imported)
    _, draft = load_drafts(imported)["chase-freedom-flex"]
    url = ["https://creditcards.chase.com/cash-back-credit-cards/freedom/flex"]
    first = promote(draft, None, catalog, url, date(2026, 12, 12)).card
    later = promote(_with_award(first), first, catalog, url, TODAY)
    assert [a.id for a in later.card.point_awards] == ["anniversary-night"]
    assert later.card.point_awards[0].valid_from == TODAY
    assert any("points award added" in e.summary for e in later.changelog)


def _write_catalog_list(paths: DataPaths, name: str, key: str, rows: list[dict[str, Any]]) -> None:
    doc = yamlio.load(paths.catalog / name)
    doc[key] = rows
    yamlio.dump(doc, paths.catalog / name)


def test_validate_checks_transfer_partners_and_rule_cards(imported: DataPaths) -> None:
    row = {
        "from_program": "chase-ur",
        "to_program": "world-of-hyatt",
        "ratio_from": 1,
        "ratio_to": 1,
        "valid_from": "2026-12-13",
        "sources": SRC,
    }
    _write_catalog_list(
        imported,
        "transfer-partners.yaml",
        "transfer_partners",
        [row, row | {"ratio_to": 2}, row | {"requires_any": ["no-such-card"]}],
    )
    rule = _rule(
        rule_type="not_while_holding",
        params={"effect": "no_approval", "on": "this_card"},
        scope={"cards": ["no-such-card"]},
    )
    _write_catalog_list(imported, "issuer-rules.yaml", "rules", [rule])
    errors = validate(imported, golden=False).errors
    assert any("overlapping effective dates for transfer partner" in e for e in errors)
    assert any("unknown/unverified card 'no-such-card'" in e for e in errors)
    assert any("issuer rule x-rule: unknown card 'no-such-card'" in e for e in errors)


def test_openpoints_transfers_cross_check() -> None:
    upstream, unmapped = read_transfers(FIXTURES / "openpoints", TODAY)
    by_key = {(u.from_program, u.to_program): u for u in upstream}
    hyatt = by_key[("chase-ur", "world-of-hyatt")]
    assert (hyatt.ratio_from, hyatt.ratio_to) == (1, 1)
    assert ("us/cards/chase/sapphire-preferred", 4, 3) in hyatt.by_card
    assert "global/programs/virgin-red" in unmapped

    def tp(to: str, a: int, b: int, **extra: Any) -> TransferPartner:
        return TransferPartner.model_validate(
            {
                "from_program": "chase-ur",
                "to_program": to,
                "ratio_from": a,
                "ratio_to": b,
                "valid_from": TODAY,
                "sources": SRC,
            }
            | extra
        )

    ours = [
        tp("world-of-hyatt", 4, 3, requires_any=["chase-sapphire-preferred"]),  # card ratio
        tp("united-mileageplus", 2, 1),  # differs
        tp("marriott-bonvoy", 1, 1),  # not upstream in the fixture
    ]
    report = compare(ours, upstream, TODAY)
    assert [t.to_program for t, _ in report.ratio_differs] == ["united-mileageplus"]
    assert [t.to_program for t in report.missing_upstream] == ["marriott-bonvoy"]
    assert report.missing_here == []
    # A row that has ended doesn't count.
    ended = [tp("marriott-bonvoy", 1, 1, valid_from=date(2026, 1, 1), valid_to=TODAY)]
    assert compare(ended, upstream, TODAY).missing_upstream == []
