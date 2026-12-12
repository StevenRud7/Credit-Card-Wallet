"""`carddata import <source>`: upstream checkout -> drafts/<issuer>/<slug>.yaml.

For each upstream card (US personal only), the adapter's normalized snapshot is stored on
the matching draft under `upstream.<source>`, then the draft's proposed fields are
re-merged from all its snapshots. Verified cards in catalog/ are never modified; a draft
next to a verified card is a proposed change for review.

Matching: manual alias -> same slug -> same issuer + normalized name -> new draft.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from carddata import clock, yamlio
from carddata.adapters import AdapterRecord, get_adapter
from carddata.adapters.common import normalized_key
from carddata.catalog import load_catalog, load_drafts, write_card
from carddata.fetch import load_manifest
from carddata.merge import merge_draft, palette_color
from carddata.models import CardFile
from carddata.paths import DataPaths


class CardImportError(RuntimeError):
    pass


@dataclass(slots=True)
class ImportReport:
    source: str
    commit_sha: str
    cards: int = 0
    created: int = 0
    matched_by: Counter[str] = field(default_factory=Counter)
    unmapped: Counter[str] = field(default_factory=Counter)
    removed_drafts: int = 0


def _aliases(paths: DataPaths) -> dict[str, str]:
    file = paths.mappings / "card-aliases.yaml"
    if not file.exists():
        return {}
    data = yamlio.plain(yamlio.load(file)) or {}
    return dict(data.get("aliases") or {})


def _draft_path(paths: DataPaths, card: CardFile) -> Path:
    return paths.drafts / (card.issuer or "unknown") / f"{card.slug}.yaml"


def import_source(source: str, paths: DataPaths, today: date | None = None) -> ImportReport:
    today = today or clock.today()
    manifest = load_manifest(paths)
    entry = manifest["sources"].get(source)
    checkout = paths.upstream / source
    if entry is None or not checkout.exists():
        raise CardImportError(
            f"{source} has not been fetched; run `carddata fetch --source {source}`"
        )
    commit = str(entry["commit_sha"])

    catalog = load_catalog(paths)
    known_issuers = catalog.issuer_slugs
    aliases = _aliases(paths)
    drafts = {slug: card for slug, (_, card) in load_drafts(paths).items()}
    old_paths = {slug: path for slug, (path, _) in load_drafts(paths).items()}

    # Start clean for this source: its snapshots are fully rebuilt.
    for slug, card in list(drafts.items()):
        if source in card.upstream:
            upstream = {k: v for k, v in card.upstream.items() if k != source}
            if upstream:
                drafts[slug] = card.model_copy(update={"upstream": upstream})
            else:
                # Only this source knew the card: it must be re-matched from scratch.
                del drafts[slug]

    # Cross-source name index: drafts as they were BEFORE this source was imported, so
    # duplicate records inside one source can never absorb each other.
    by_key: dict[str, str] = {}
    for slug, card in drafts.items():
        for snap in card.upstream.values():
            by_key.setdefault(normalized_key(snap.issuer, snap.name), slug)

    report = ImportReport(source=source, commit_sha=commit)
    records = list(get_adapter(source)(checkout, commit))
    report.cards = len(records)
    assigned = _assign(records, source, aliases, drafts, by_key, set(old_paths), report)

    keys: dict[str, list[str]] = {}
    for record in records:
        keys.setdefault(normalized_key(record.issuer, record.snapshot.name), []).append(
            record.upstream_id
        )
    duplicates = {k: ids for k, ids in keys.items() if len(ids) > 1}

    for record, slug in zip(records, assigned, strict=True):
        for item in record.snapshot.unmapped:
            report.unmapped[item] += 1
        snapshot = record.snapshot
        dup = duplicates.get(normalized_key(record.issuer, snapshot.name))
        if dup:
            others = ", ".join(i for i in dup if i != record.upstream_id)
            snapshot = snapshot.model_copy(
                update={
                    "notes": [*snapshot.notes, f"possible duplicate upstream record(s): {others}"]
                }
            )
        existing = drafts.get(slug)
        if existing is None:
            report.created += 1
        card = existing or CardFile(
            slug=slug,
            name=snapshot.name,
            issuer=record.issuer or "unknown",
            network=snapshot.network or "unknown",
            color=palette_color(slug),
        )
        drafts[slug] = card.model_copy(update={"upstream": {**card.upstream, source: snapshot}})
    for slug, stale in old_paths.items():
        if slug not in drafts:
            stale.unlink()
            report.removed_drafts += 1
    for slug, card in drafts.items():
        old = old_paths.get(slug)
        merged = merge_draft(card, known_issuers, today)
        new_path = _draft_path(paths, merged)
        if old is not None and old != new_path:
            old.unlink()
        write_card(merged, new_path)

    _write_import_report(paths, report)
    return report


def _assign(
    records: list[AdapterRecord],
    source: str,
    aliases: dict[str, str],
    drafts: dict[str, CardFile],
    by_key: dict[str, str],
    previous_slugs: set[str],
    report: ImportReport,
) -> list[str]:
    """Pick a draft slug for every record, in passes, so the result never depends on the
    order records arrive in: alias -> exact slug -> cross-source name -> new draft."""
    slugs: list[str | None] = [None] * len(records)
    claimed: set[str] = set()

    def take(i: int, slug: str, how: str) -> None:
        slugs[i] = slug
        claimed.add(slug)
        report.matched_by[how] += 1

    for i, r in enumerate(records):
        alias = aliases.get(f"{source}:{r.upstream_id}")
        if alias and alias not in claimed:
            take(i, alias, "alias")
    for i, r in enumerate(records):
        if (
            slugs[i] is None
            and r.proposed_slug not in claimed
            and (r.proposed_slug in drafts or r.proposed_slug in previous_slugs)
        ):
            take(i, r.proposed_slug, "slug")
    for i, r in enumerate(records):
        if slugs[i] is None:
            slug = by_key.get(normalized_key(r.issuer, r.snapshot.name))
            if slug and slug not in claimed and source not in drafts[slug].upstream:
                take(i, slug, "name")
    for i, r in enumerate(records):
        if slugs[i] is None:
            candidate, n = r.proposed_slug, 2
            while candidate in claimed:
                candidate, n = f"{r.proposed_slug}-{n}", n + 1
            take(i, candidate, "new")
    return [s for s in slugs if s is not None]


def _write_import_report(paths: DataPaths, report: ImportReport) -> None:
    paths.review.mkdir(parents=True, exist_ok=True)
    data = {
        "source": report.source,
        "commit_sha": report.commit_sha,
        "cards": report.cards,
        "created_drafts": report.created,
        "matched_by": dict(report.matched_by),
        "removed_drafts": report.removed_drafts,
        "unmapped": dict(report.unmapped.most_common()),
    }
    (paths.review / f"import-{report.source}.json").write_text(
        json.dumps(data, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
