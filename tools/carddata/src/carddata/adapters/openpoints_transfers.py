"""open-points transfer partners (data ODbL 1.0): a cross-check for transfer-partners.yaml.

Reads data/us/transfers/<program>/<partner>.json. Each file is an `initial.state` plus dated
`events`, replayed like the card files (only events in force today). A card-specific ratio
(`ratio_by_card`) is reported next to the program ratio. Programs are mapped through
mappings/openpoints.yaml; unmapped ids are reported, never guessed.

Nothing here writes the catalog: `carddata transfers` only compares and reports.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

from carddata.adapters.openpoints import replay
from carddata.mappings import load_mapping
from carddata.models import TransferPartner


@dataclass(frozen=True, slots=True)
class UpstreamTransfer:
    from_program: str
    to_program: str
    ratio_from: int
    ratio_to: int
    ref: str  # data/us/transfers/<program>/<partner>.json
    by_card: tuple[tuple[str, int, int], ...] = ()  # (upstream card id, from, to)
    status: str = "active"


@dataclass(slots=True)
class TransferReport:
    upstream: list[UpstreamTransfer] = field(default_factory=list)
    unmapped: list[str] = field(default_factory=list)
    missing_here: list[UpstreamTransfer] = field(default_factory=list)
    missing_upstream: list[TransferPartner] = field(default_factory=list)
    ratio_differs: list[tuple[TransferPartner, UpstreamTransfer]] = field(default_factory=list)


def _ratio(value: Any) -> tuple[int, int] | None:
    if isinstance(value, dict) and isinstance(value.get("from"), int):
        to = value.get("to")
        if isinstance(to, int) and value["from"] > 0 and to > 0:
            return value["from"], to
    return None


def read_transfers(
    checkout: Path, today: date, mappings_dir: Path | None = None
) -> tuple[list[UpstreamTransfer], list[str]]:
    programs: dict[str, str] = load_mapping("openpoints", mappings_dir).get("programs", {})
    out: list[UpstreamTransfer] = []
    unmapped: set[str] = set()
    for path in sorted((checkout / "data" / "us" / "transfers").glob("*/*.json")):
        raw = json.loads(path.read_text(encoding="utf-8"))
        state, _ = replay(raw, today)
        ref = path.relative_to(checkout).as_posix()
        frm, to = programs.get(str(state.get("from"))), programs.get(str(state.get("to")))
        if frm is None or to is None:
            unmapped.update(
                str(state.get(k)) for k in ("from", "to") if programs.get(str(state.get(k))) is None
            )
            continue
        ratio = _ratio(state.get("ratio"))
        if ratio is None:
            unmapped.add(f"{ref}: no ratio")
            continue
        by_card = tuple(
            (card, *r)
            for card, value in sorted((state.get("ratio_by_card") or {}).items())
            if (r := _ratio(value)) is not None
        )
        out.append(
            UpstreamTransfer(
                frm, to, *ratio, ref=ref, by_card=by_card, status=str(state.get("status"))
            )
        )
    return out, sorted(unmapped)


def _same_ratio(a: tuple[int, int], b: tuple[int, int]) -> bool:
    return a[0] * b[1] == a[1] * b[0]


def compare(
    catalog_rows: list[TransferPartner], upstream: list[UpstreamTransfer], today: date
) -> TransferReport:
    """Current catalog rows vs. upstream. Several upstream partners can map to one of ours
    (BA, Iberia, Aer Lingus -> avios); they agree when any of them matches."""
    report = TransferReport(upstream=upstream)
    current = [
        t
        for t in catalog_rows
        if t.valid_from <= today and (t.valid_to is None or today < t.valid_to)
    ]
    ours = {(t.from_program, t.to_program) for t in current}
    active = [u for u in upstream if u.status == "active"]
    theirs: dict[tuple[str, str], list[UpstreamTransfer]] = {}
    for u in active:
        theirs.setdefault((u.from_program, u.to_program), []).append(u)
    seen: set[tuple[str, str]] = set()
    for u in active:
        key = (u.from_program, u.to_program)
        if key not in ours and key not in seen:
            report.missing_here.append(u)
            seen.add(key)
    for t in current:
        matches = theirs.get((t.from_program, t.to_program))
        if not matches:
            report.missing_upstream.append(t)
            continue
        ratio = (t.ratio_from, t.ratio_to)
        options = [(u.ratio_from, u.ratio_to) for u in matches] + [
            (a, b) for u in matches for _, a, b in u.by_card
        ]
        if not any(_same_ratio(ratio, o) for o in options):
            report.ratio_differs.append((t, matches[0]))
    return report
