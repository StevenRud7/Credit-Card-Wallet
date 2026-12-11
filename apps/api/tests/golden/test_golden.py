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
