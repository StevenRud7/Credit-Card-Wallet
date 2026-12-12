"""Load the curated mapping files and classify free-text earn labels."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any

from carddata import yamlio
from carddata.models import CategoriesFile
from carddata.paths import data_paths


def _compile(pattern: str) -> re.Pattern[str]:
    # Folded YAML scalars put spaces after "|" at line breaks; remove them.
    cleaned = re.sub(r"\|\s+", "|", pattern.strip())
    cleaned = re.sub(r"\s+\|", "|", cleaned)
    return re.compile(cleaned, re.IGNORECASE)


@cache
def load_mapping(name: str, mappings_dir: Path | None = None) -> dict[str, Any]:
    directory = mappings_dir or data_paths().mappings
    data: dict[str, Any] = yamlio.plain(yamlio.load(directory / f"{name}.yaml"))
    return data


@cache
def category_parents(catalog_dir: Path | None = None) -> dict[str, str | None]:
    directory = catalog_dir or data_paths().catalog
    file = CategoriesFile.model_validate(yamlio.plain(yamlio.load(directory / "categories.yaml")))
    return {c.slug: c.parent for c in file.categories}


def drop_redundant_children(categories: list[str], parents: dict[str, str | None]) -> list[str]:
    """Remove categories whose ancestor is also present (travel covers airfare...)."""
    chosen = set(categories)

    def has_ancestor_in(cat: str) -> bool:
        seen: set[str] = set()
        parent = parents.get(cat)
        while parent is not None and parent not in seen:
            if parent in chosen:
                return True
            seen.add(parent)
            parent = parents.get(parent)
        return False

    return [c for c in categories if not has_ancestor_in(c)]


@dataclass(slots=True)
class LabelResult:
    targets: list[str] = field(default_factory=list)  # "category:dining", "portal:travel_general"
    exclusions: list[str] = field(default_factory=list)  # category slugs
    notes: list[str] = field(default_factory=list)
    report: str | None = None  # reason the label could not be mapped
    requires_activation: bool = False


_EXCLUSION_TEXT = re.compile(r"\(?\b(exclud\w*|not including)\b[^)]*\)?", re.IGNORECASE)


@dataclass(slots=True)
class LabelClassifier:
    report: list[tuple[re.Pattern[str], str]]
    special: list[tuple[re.Pattern[str], str]]
    keywords: dict[str, re.Pattern[str]]
    exclusions: dict[str, re.Pattern[str]]
    qualifiers: list[tuple[re.Pattern[str], str]]
    parents: dict[str, str | None]

    @classmethod
    def from_mapping(
        cls, labels: dict[str, Any], parents: dict[str, str | None]
    ) -> LabelClassifier:
        return cls(
            report=[(_compile(r["pattern"]), r["reason"]) for r in labels.get("report", [])],
            special=[(_compile(r["pattern"]), r["type"]) for r in labels.get("special", [])],
            keywords={k: _compile(v) for k, v in labels.get("keywords", {}).items()},
            exclusions={k: _compile(v) for k, v in labels.get("exclusions", {}).items()},
            qualifiers=[(_compile(q["pattern"]), q["note"]) for q in labels.get("qualifiers", [])],
            parents=parents,
        )

    def classify(self, label: str) -> LabelResult:
        result = LabelResult()
        result.exclusions = [cat for cat, pat in self.exclusions.items() if pat.search(label)]
        if _EXCLUSION_TEXT.search(label):
            result.notes.append(f"label mentions exclusions: {label!r}")
        text = _EXCLUSION_TEXT.sub(" ", label)

        for pattern, reason in self.report:
            if pattern.search(text):
                result.report = reason
                return result

        result.notes += [note for pattern, note in self.qualifiers if pattern.search(text)]
        found = [cat for cat, pat in self.keywords.items() if pat.search(text)]
        found = drop_redundant_children(found, self.parents)

        for pattern, kind in self.special:
            if not pattern.search(text):
                continue
            if kind == "portal":
                # The portal's own name ("... Travel") must not count as a travel category.
                rest = pattern.sub(" ", text)
                found_rest = [cat for cat, pat in self.keywords.items() if pat.search(rest)]
                travel = [c for c in found_rest if c != "travel_general"] or ["travel_general"]
                result.targets = [
                    f"portal:{c}" for c in drop_redundant_children(travel, self.parents)
                ]
            elif kind == "rotating":
                result.targets = ["rotating"]
                result.requires_activation = "activat" in text.lower()
            else:
                result.targets = [kind]
            return result

        if not found:
            result.report = "no category recognized"
            return result
        result.targets = [f"category:{c}" for c in found]
        return result
