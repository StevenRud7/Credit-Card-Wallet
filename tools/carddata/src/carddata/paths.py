"""Repository paths used by the card data tooling (overridable for tests via CARDDATA_ROOT)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[4]
TOOL_ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True, slots=True)
class DataPaths:
    root: Path  # the card-data/ directory

    @property
    def catalog(self) -> Path:
        return self.root / "catalog"

    @property
    def cards(self) -> Path:
        return self.catalog / "cards"

    @property
    def drafts(self) -> Path:
        return self.root / "drafts"

    @property
    def review(self) -> Path:
        return self.root / "review"

    @property
    def upstream(self) -> Path:
        return self.root / "upstream"

    @property
    def manifest(self) -> Path:
        return self.upstream / "manifest.json"

    @property
    def schema(self) -> Path:
        return self.root / "schema"

    @property
    def dist(self) -> Path:
        return self.root / "dist"

    @property
    def changelog(self) -> Path:
        return self.root / "changelog.yaml"

    @property
    def attribution_md(self) -> Path:
        return self.root / "ATTRIBUTION.md"

    @property
    def notices_md(self) -> Path:
        return self.root.parent / "THIRD_PARTY_NOTICES.md"

    @property
    def mappings(self) -> Path:
        return TOOL_ROOT / "mappings"


def data_paths() -> DataPaths:
    override = os.environ.get("CARDDATA_ROOT")
    return DataPaths(Path(override) if override else REPO_ROOT / "card-data")
