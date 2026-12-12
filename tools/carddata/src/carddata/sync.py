"""`carddata sync`: fetch -> import -> reconcile, plus a "what changed upstream" list.

Meant to run weekly (scheduled job or by hand). It NEVER publishes: verified cards in
catalog/ are untouched; changes only appear as drafts and in review/UPSTREAM_CHANGES.md.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field

from carddata import clock
from carddata.catalog import load_drafts
from carddata.fetch import fetch_source
from carddata.importer import import_source
from carddata.paths import DataPaths
from carddata.reconcile import reconcile
from carddata.sources import SOURCES


@dataclass(slots=True)
class SyncReport:
    changed: dict[str, list[str]] = field(default_factory=dict)  # slug -> sources that changed
    added: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)


def _fingerprints(paths: DataPaths) -> dict[str, dict[str, str]]:
    out: dict[str, dict[str, str]] = {}
    for slug, (_, card) in load_drafts(paths).items():
        out[slug] = {
            src: hashlib.sha256(
                json.dumps(snap.model_dump(mode="json", exclude={"ref"}), sort_keys=True).encode()
            ).hexdigest()
            for src, snap in card.upstream.items()
        }
    return out


def sync(paths: DataPaths, *, fetch: bool = True) -> SyncReport:
    before = _fingerprints(paths)
    for key, source in SOURCES.items():
        if not source.approved:
            continue
        if fetch:
            fetch_source(key, paths)
        import_source(key, paths)
    reconcile(paths)
    after = _fingerprints(paths)

    report = SyncReport(
        added=sorted(set(after) - set(before)),
        removed=sorted(set(before) - set(after)),
    )
    for slug in sorted(set(before) & set(after)):
        changed = [
            s
            for s in sorted(set(before[slug]) | set(after[slug]))
            if before[slug].get(s) != after[slug].get(s)
        ]
        if changed:
            report.changed[slug] = changed

    lines = [
        "# What changed upstream",
        "",
        f"`carddata sync` on {clock.today().isoformat()}. Nothing was published; review the "
        "listed drafts (see REVIEW.md) and promote with `carddata review <slug>`.",
        "",
        f"- New drafts: {len(report.added)}",
        f"- Drafts whose upstream data changed: {len(report.changed)}",
        f"- Drafts no longer in any source: {len(report.removed)}",
        "",
    ]
    if report.changed:
        lines += (
            ["## Changed", ""]
            + [f"- `{s}` ({', '.join(src)})" for s, src in report.changed.items()]
            + [""]
        )
    if report.added:
        lines += ["## New", ""] + [f"- `{s}`" for s in report.added] + [""]
    if report.removed:
        lines += ["## Removed", ""] + [f"- `{s}`" for s in report.removed] + [""]
    paths.review.mkdir(parents=True, exist_ok=True)
    (paths.review / "UPSTREAM_CHANGES.md").write_text(
        "\n".join(lines), encoding="utf-8", newline="\n"
    )
    return report
