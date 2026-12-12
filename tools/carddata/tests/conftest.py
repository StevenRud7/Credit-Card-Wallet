"""A throwaway card-data/ tree per test: real catalog files + small upstream fixtures."""

from __future__ import annotations

import json
import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest

from carddata.fetch import sha256_file
from carddata.mappings import category_parents, load_mapping
from carddata.paths import REPO_ROOT, DataPaths

FIXTURES = Path(__file__).parent / "fixtures"
SHAS = {"opencard": "a" * 40, "benefits": "b" * 40, "openpoints": "c" * 40}


@pytest.fixture
def paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[DataPaths]:
    root = tmp_path / "card-data"
    # Reference data only: the real verified cards (and rotating calendars, which name them)
    # would make results test-dependent; `carddata validate` checks them instead.
    shutil.copytree(
        REPO_ROOT / "card-data" / "catalog",
        root / "catalog",
        ignore=lambda d, names: ["cards", "rotating"] if Path(d).name == "catalog" else [],
    )
    shutil.copy(REPO_ROOT / "card-data" / "changelog.yaml", root / "changelog.yaml")
    manifest: dict[str, dict[str, object]] = {"sources": {}}
    for key, name, repo, licenses in (
        (
            "opencard",
            "opencard-db",
            "https://github.com/thedavidweng/opencard-db",
            {"LICENSE": "MIT", "LICENSE-DATA": "CC-BY-4.0"},
        ),
        (
            "benefits",
            "us-credit-card-benefits",
            "https://github.com/tiepnv2508/us-credit-card-benefits",
            {"LICENSE": "MIT"},
        ),
        (
            "openpoints",
            "open-points",
            "https://github.com/momentmaker/open-points",
            {"LICENSE": "MIT", "LICENSE-DATA": "ODbL-1.0"},
        ),
    ):
        shutil.copytree(FIXTURES / key, root / "upstream" / key)
        manifest["sources"][key] = {
            "name": name,
            "repo_url": repo,
            "branch": "main",
            "commit_sha": SHAS[key],
            "fetched_at": "2026-12-12T00:00:00+00:00",
            "licenses": licenses,
            "license_sha256": {f: sha256_file(root / "upstream" / key / f) for f in licenses},
        }
    (root / "upstream" / "manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    (tmp_path / "THIRD_PARTY_NOTICES.md").write_text("# Third-Party Notices\n", encoding="utf-8")
    monkeypatch.setenv("CARDDATA_ROOT", str(root))
    load_mapping.cache_clear()
    category_parents.cache_clear()
    yield DataPaths(root)
    load_mapping.cache_clear()
    category_parents.cache_clear()


@pytest.fixture
def imported(paths: DataPaths) -> DataPaths:
    from carddata.importer import import_source

    import_source("opencard", paths)
    import_source("benefits", paths)
    return paths
