from __future__ import annotations

from pathlib import Path

import pytest

from carddata.fetch import FetchError, check_licenses, fetch_source, remove_images, sha256_file
from carddata.paths import DataPaths
from carddata.sources import SOURCES, LicenseId, detect_license, forbidden_terms
from tests.conftest import FIXTURES

COMMONS_CLAUSE = (FIXTURES / "opencard" / "LICENSE").read_text(encoding="utf-8") + (
    "\n“Commons Clause” License Condition v1.0\nthe grant of rights under the License "
    "will not include, and the License does not grant to you, the right to Sell the Software."
)


def test_detects_real_upstream_licenses() -> None:
    assert (
        detect_license((FIXTURES / "opencard" / "LICENSE").read_text(encoding="utf-8"))
        is LicenseId.MIT
    )
    assert (
        detect_license((FIXTURES / "opencard" / "LICENSE-DATA").read_text(encoding="utf-8"))
        is LicenseId.CC_BY_4
    )
    assert (
        detect_license((FIXTURES / "benefits" / "LICENSE").read_text(encoding="utf-8"))
        is LicenseId.MIT
    )
    assert detect_license("All rights reserved.") is None


@pytest.mark.parametrize(
    ("text", "term"),
    [
        (COMMONS_CLAUSE, "Commons Clause"),
        ("Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0)", "Non-commercial"),
        ("CC BY-ND 4.0 NoDerivatives", "No-derivatives"),
    ],
)
def test_forbidden_terms(text: str, term: str) -> None:
    assert any(term in found for found in forbidden_terms(text))


def test_rejected_source_is_never_fetched(paths: DataPaths) -> None:
    assert not SOURCES["bonuses"].approved
    with pytest.raises(FetchError, match="Commons Clause"):
        fetch_source("bonuses", paths)


def test_license_check_passes_and_records_hashes() -> None:
    hashes = check_licenses(SOURCES["opencard"], FIXTURES / "opencard", None, accept_change=False)
    assert set(hashes) == {"LICENSE", "LICENSE-DATA"}


def test_changed_license_fails_loudly_unless_accepted() -> None:
    previous = {"license_sha256": {"LICENSE": "0" * 64}}
    with pytest.raises(FetchError, match="CHANGED"):
        check_licenses(SOURCES["benefits"], FIXTURES / "benefits", previous, accept_change=False)
    hashes = check_licenses(
        SOURCES["benefits"], FIXTURES / "benefits", previous, accept_change=True
    )
    assert hashes["LICENSE"] == sha256_file(FIXTURES / "benefits" / "LICENSE")


def test_wrong_or_missing_license_fails(tmp_path: Path) -> None:
    (tmp_path / "LICENSE").write_text(COMMONS_CLAUSE, encoding="utf-8")
    with pytest.raises(FetchError, match="forbidden terms"):
        check_licenses(SOURCES["benefits"], tmp_path, None, accept_change=False)
    (tmp_path / "LICENSE").write_text("Proprietary. All rights reserved.", encoding="utf-8")
    with pytest.raises(FetchError, match="is not MIT"):
        check_licenses(SOURCES["benefits"], tmp_path, None, accept_change=False)
    (tmp_path / "LICENSE").unlink()
    with pytest.raises(FetchError, match="missing"):
        check_licenses(SOURCES["benefits"], tmp_path, None, accept_change=False)


def test_image_files_are_removed(tmp_path: Path) -> None:
    (tmp_path / "images").mkdir()
    for name in ("card.png", "logo.SVG", "keep.json"):
        (tmp_path / "images" / name).write_text("x", encoding="utf-8")
    assert remove_images(tmp_path) == 2
    assert [p.name for p in (tmp_path / "images").iterdir()] == ["keep.json"]
