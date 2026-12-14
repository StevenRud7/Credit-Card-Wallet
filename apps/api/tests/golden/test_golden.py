"""Run every golden scenario in this directory."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml

from app.domain.scenario import check_scenario, load_scenario

GOLDEN_DIR = Path(__file__).parent
FILES = sorted(GOLDEN_DIR.glob("*.yaml"))


def _load(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def test_required_scenarios_exist() -> None:
    names = {p.stem for p in FILES}
    assert {
        "rotating_cap",
        "cardmember_year_cap",
        "exclusion_superstore",
        "pooling_unlock",
        "rule_change_midyear",
        "refund",
        "household_pooling_same_member",
        "household_pooling_shared",
        "fee_check_feb29",
        "credits_tracker",
        "signup_bonus_refund",
        "fit_cap_aware",
        "what_if_remove",
        "ecosystem_household",
        "planner_524_block",
        "planner_mortgage_pause",
        "planner_bonus_unreachable",
        "planner_once_per_card",
        "planner_household_524",
    } <= names


@pytest.mark.parametrize("path", FILES, ids=[p.stem for p in FILES])
def test_golden_scenario(path: Path) -> None:
    failures = check_scenario(load_scenario(_load(path)))
    assert not failures, "\n".join(failures)


def test_checker_reports_wrong_expectations() -> None:
    data = _load(GOLDEN_DIR / "rule_change_midyear.yaml")
    data["expect"]["transactions"]["t2"]["earned"] = "999"
    failures = check_scenario(load_scenario(data))
    assert any("t2.earned: expected 999" in f for f in failures)


@pytest.mark.parametrize(
    ("stem", "block", "field", "fragment"),
    [
        ("fee_check_feb29", "fee_check", "next_fee_date", "next_fee_date: expected 2027-03-01"),
        ("credits_tracker", "credits", "keys", "keys: expected"),
        ("signup_bonus_refund", "signup_bonus", "status", "status: expected met"),
        ("fit_cap_aware", "fit", "overlap_pct", "overlap_pct: expected 61"),
        ("what_if_remove", "what_if", "overlap_pct", "overlap_pct: expected 1"),
        ("ecosystem_household", "ecosystem", "pooling_value", "pooling_value: expected 9"),
    ],
)
def test_checker_reports_wrong_planning_expectations(
    stem: str, block: str, field: str, fragment: str
) -> None:
    data = _load(GOLDEN_DIR / f"{stem}.yaml")
    wrong = {
        "next_fee_date": "2027-03-01",
        "keys": ["uber"],
        "status": "met",
        "overlap_pct": "61" if block == "fit" else "1",
        "pooling_value": "9",
    }[field]
    data["expect"][block][0][field] = wrong
    failures = check_scenario(load_scenario(data))
    assert any(fragment in f for f in failures), failures


def test_checker_reports_unknown_result_fields() -> None:
    data = _load(GOLDEN_DIR / "fit_cap_aware.yaml")
    data["expect"]["fit"][0]["not_a_field"] = 1
    failures = check_scenario(load_scenario(data))
    assert any("not_a_field: no such result field" in f for f in failures)


@pytest.mark.parametrize(
    ("field", "wrong", "fragment"),
    [
        (
            "picks",
            [{"card": "a-double", "apply_on": "2027-03-11"}],
            "apply_on: expected 2027-03-11",
        ),
        ("month_status", {"2027-01": "pick"}, "month_status.2027-01: expected pick"),
        ("new_cards_24", 4, "new_cards_24: expected 4, got 5"),
        (
            "candidate_results",
            {"a-double": {"why_not_include": ["nope"]}},
            "lack 'nope'",
        ),
    ],
)
def test_checker_reports_wrong_planner_expectations(
    field: str, wrong: object, fragment: str
) -> None:
    data = _load(GOLDEN_DIR / "planner_524_block.yaml")
    data["expect"]["planner"][0][field] = wrong
    failures = check_scenario(load_scenario(data))
    assert any(fragment in f for f in failures), failures
