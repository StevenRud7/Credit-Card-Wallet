"""`carddata reconcile`: compare sources field by field and write review/REVIEW.md (+ .json).

For every draft: conflicts between upstream sources (side by side), fields still missing
for verification, unmapped upstream values, and differences from the verified catalog
card (if one exists). Conflicts are review items; nothing is published automatically.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import asdict, dataclass, field
from decimal import Decimal
from typing import Any

from carddata import clock
from carddata.adapters.common import normalized_key
from carddata.catalog import Catalog, load_catalog, load_drafts
from carddata.fetch import load_manifest
from carddata.mappings import load_mapping
from carddata.models import CardFile, UpstreamSnapshot
from carddata.paths import DataPaths

# Review order: the brief's "top" issuers first (PROJECT_BRIEF.md 9.5).
TOP_ISSUERS = [
    "chase", "amex", "capital-one", "citi", "bank-of-america", "wells-fargo", "discover",
    "us-bank", "barclays",
]  # fmt: skip


@dataclass(slots=True)
class Conflict:
    field: str
    values: dict[str, str]


@dataclass(slots=True)
class CardReview:
    slug: str
    name: str
    issuer: str
    data_status: str
    sources: list[str]
    in_catalog: bool
    conflicts: list[Conflict] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    unmapped: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    catalog_diff: list[str] = field(default_factory=list)

    @property
    def clean(self) -> bool:
        return not (self.conflicts or self.missing or self.unmapped or self.catalog_diff)


def _fmt(value: Any) -> str:
    if value is None:
        return "—"
    if isinstance(value, Decimal):
        return format(value.normalize(), "f")
    return str(value)


def _cents(value: int | None) -> str:
    return "—" if value is None else f"${value / 100:,.2f}"


def _earn_map(snapshot: UpstreamSnapshot) -> dict[str, Decimal]:
    out: dict[str, Decimal] = {}
    if snapshot.base_multiplier is not None:
        out["base"] = snapshot.base_multiplier
    for item in snapshot.earn:
        for target in item.targets:
            if target == "activation":
                continue
            out[target] = max(out.get(target, Decimal(0)), item.multiplier)
    return out


def _bonus(snapshot: UpstreamSnapshot) -> str | None:
    b = snapshot.signup_bonus
    if b is None:
        return None
    if b.reward is None:
        reward = "a rewards match"
    elif b.reward.points:
        reward = f"{b.reward.points:,} pts"
    else:
        reward = _cents(b.reward.cents)
    return f"{reward} after {_cents(b.min_spend_cents)} in {b.window_days} days"


def _conflicts(upstream: dict[str, UpstreamSnapshot]) -> list[Conflict]:
    if len(upstream) < 2:
        return []
    out: list[Conflict] = []
    scalar_fields: dict[str, Any] = {
        "name": lambda s: normalized_key(s.issuer, s.name).split(":", 1)[1],
        "issuer": lambda s: s.issuer,
        "network": lambda s: s.network,
        "status": lambda s: s.status,
        "program": lambda s: s.program,
        "annual fee": lambda s: (
            _cents(s.annual_fee_cents) if s.annual_fee_cents is not None else None
        ),
        "first-year fee": lambda s: (
            _cents(s.first_year_fee_cents) if s.first_year_fee_cents is not None else None
        ),
        "foreign transaction fee": lambda s: (
            f"{s.fx_fee_bps / 100:g}%" if s.fx_fee_bps is not None else None
        ),
        "sign-up bonus": _bonus,
    }
    for name, getter in scalar_fields.items():
        values = {src: getter(snap) for src, snap in upstream.items()}
        present = {k: v for k, v in values.items() if v is not None}
        if len(present) >= 2 and len({str(v) for v in present.values()}) > 1:
            label = "name (normalized)" if name == "name" else name
            out.append(Conflict(label, {k: _fmt(v) for k, v in values.items()}))

    maps = {src: _earn_map(snap) for src, snap in upstream.items()}
    targets = sorted({t for m in maps.values() for t in m})
    for target in targets:
        values = {src: m.get(target) for src, m in maps.items()}
        present = {k: v for k, v in values.items() if v is not None}
        if len(set(present.values())) > 1 or 0 < len(present) < len(values):
            out.append(
                Conflict(
                    f"earn {target}",
                    {
                        k: (f"{_fmt(v)}x" if v is not None else "not listed")
                        for k, v in values.items()
                    },
                )
            )
    return out


def _missing(card: CardFile, catalog: Catalog) -> list[str]:
    missing: list[str] = []
    if card.issuer not in catalog.issuer_slugs:
        missing.append(f"issuer {card.issuer!r} not in catalog/issuers.yaml")
    if card.network not in catalog.network_slugs:
        missing.append(f"network {card.network!r} not in catalog/networks.yaml")
    if not card.program:
        missing.append("reward program")
    elif card.program not in catalog.program_slugs:
        missing.append(f"program {card.program!r} not in catalog/programs.yaml")
    if not card.fees:
        missing.append("annual fee")
    elif card.fees[0].fx_fee_bps is None:
        missing.append("foreign transaction fee")
    if not any(e.match.type.value == "base" for e in card.earn):
        missing.append("base earn rate")
    if not card.public_url:
        missing.append("issuer product page URL")
    return missing


def _catalog_diff(draft: CardFile, verified: CardFile) -> list[str]:
    diffs: list[str] = []
    for name in ("name", "issuer", "network", "program", "status", "public_url"):
        a, b = getattr(verified, name), getattr(draft, name)
        if a != b:
            diffs.append(f"{name}: catalog {_fmt(a)} vs upstream {_fmt(b)}")
    if verified.fees and draft.fees:
        cur = verified.fees[-1]
        new = draft.fees[0]
        for name in ("annual_fee_cents", "first_year_fee_cents", "fx_fee_bps"):
            if getattr(cur, name) != getattr(new, name) and getattr(new, name) is not None:
                diffs.append(
                    f"{name}: catalog {getattr(cur, name)} vs upstream {getattr(new, name)}"
                )
    cur_earn = {
        (e.match.type, e.match.category, e.match.merchant): e.multiplier
        for e in verified.earn
        if e.valid_to is None
    }
    new_earn = {
        (e.match.type, e.match.category, e.match.merchant): e.multiplier for e in draft.earn
    }
    for key in sorted(set(cur_earn) | set(new_earn), key=str):
        if cur_earn.get(key) != new_earn.get(key):
            label = ":".join(str(k.value if hasattr(k, "value") else k) for k in key if k)
            was, now = _fmt(cur_earn.get(key)), _fmt(new_earn.get(key))
            diffs.append(f"earn {label}: catalog {was} vs upstream {now}")
    return diffs


def build_reviews(paths: DataPaths) -> tuple[list[CardReview], Catalog]:
    catalog = load_catalog(paths)
    reviews: list[CardReview] = []
    for slug, (_, card) in load_drafts(paths).items():
        unmapped = [f"[{src}] {u}" for src, snap in card.upstream.items() for u in snap.unmapped]
        notes = [n for n in card.draft_notes if "unmapped:" not in n]
        verified = catalog.cards.get(slug)
        reviews.append(
            CardReview(
                slug=slug,
                name=card.name,
                issuer=card.issuer,
                data_status=card.data_status.value,
                sources=sorted(card.upstream),
                in_catalog=verified is not None,
                conflicts=_conflicts(card.upstream),
                missing=_missing(card, catalog),
                unmapped=unmapped,
                notes=notes,
                catalog_diff=_catalog_diff(card, verified) if verified else [],
            )
        )

    def order(r: CardReview) -> tuple[int, str, str]:
        rank = TOP_ISSUERS.index(r.issuer) if r.issuer in TOP_ISSUERS else len(TOP_ISSUERS)
        return (rank, r.issuer, r.name.lower())

    reviews.sort(key=order)
    return reviews, catalog


def _valuation_rows(paths: DataPaths, catalog: Catalog) -> list[tuple[str, str, str]]:
    file = paths.upstream / "benefits" / "data" / "point-values.json"
    if not file.exists():
        return []
    data = json.loads(file.read_text(encoding="utf-8"))
    currencies: dict[str, str] = load_mapping("benefits")["currencies"]
    ours = {v.program: v for v in catalog.valuations.valuations}
    rows = []
    for code, cpp in sorted(data.get("values", {}).items()):
        program = currencies.get(code)
        if program is None:
            continue
        current = ours.get(program)
        rows.append((program, _fmt(current.cpp) if current else "—", f"{cpp:g}"))
    return rows


def render_markdown(reviews: list[CardReview], paths: DataPaths, catalog: Catalog) -> str:
    manifest = load_manifest(paths)
    lines = [
        "# Card data review",
        "",
        f"Generated by `carddata reconcile` on {clock.today().isoformat()}. "
        "Everything here is a DRAFT proposal from open datasets; nothing is published "
        "until it is verified against the issuer's website (`carddata review <slug>`).",
        "",
        "## Sources",
        "",
    ]
    for key, src in sorted(manifest["sources"].items()):
        lines.append(
            f"- **{src['name']}** (`{key}`) @ `{src['commit_sha'][:12]}`, "
            f"fetched {src['fetched_at']}"
        )
    with_conflicts = [r for r in reviews if r.conflicts]
    status_counts = Counter(r.data_status for r in reviews)
    multi = [r for r in reviews if len(r.sources) > 1]
    unmapped = Counter(u.split("] ", 1)[1] for r in reviews for u in r.unmapped)
    lines += [
        "",
        "## Summary",
        "",
        "| | Count |",
        "| --- | ---: |",
        f"| Draft cards | {len(reviews)} |",
        f"| In more than one source | {len(multi)} |",
        f"| With source conflicts | {len(with_conflicts)} |",
        f"| `needs_review` (complete enough to verify) | {status_counts['needs_review']} |",
        f"| `draft` (missing issuer/program/earn data) | {status_counts['draft']} |",
        f"| Proposed changes to verified cards | {sum(1 for r in reviews if r.catalog_diff)} |",
        f"| Unmapped upstream values (total) | {sum(unmapped.values())} |",
        "",
        "## Most common unmapped values",
        "",
        "Improve `tools/carddata/mappings/*.yaml` or add merchants/rule types to reduce these.",
        "",
    ]
    for text, n in unmapped.most_common(25):
        lines.append(f"- {n} x {text}")

    rows = _valuation_rows(paths, catalog)
    if rows:
        lines += [
            "",
            "## Valuations: ours vs. us-credit-card-benefits",
            "",
            "Ours: median of three published tables (see `valuations.yaml` and "
            "docs/DATA_DECISIONS.md). Upstream: us-credit-card-benefits `data/point-values.json` "
            "(MIT), shown so large drifts stand out.",
            "",
            "| Program | Ours (cpp) | Upstream median (cpp) |",
            "| --- | ---: | ---: |",
        ]
        lines += [f"| {p} | {a} | {b} |" for p, a, b in rows]

    lines += ["", "## Cards", ""]
    current_issuer = None
    clean: list[str] = []
    for r in reviews:
        if r.clean:
            clean.append(f"`{r.slug}`")
            continue
        if r.issuer != current_issuer:
            current_issuer = r.issuer
            lines += ["", f"### Issuer: {r.issuer}", ""]
        flag = " — **VERIFIED CARD: proposed changes**" if r.in_catalog else ""
        lines.append(
            f"#### {r.name} (`{r.slug}`) · {r.data_status} · sources: {', '.join(r.sources)}{flag}"
        )
        lines.append("")
        if r.conflicts:
            srcs = sorted({k for c in r.conflicts for k in c.values})
            lines.append("| Field | " + " | ".join(srcs) + " |")
            lines.append("| --- | " + " | ".join("---" for _ in srcs) + " |")
            for c in r.conflicts:
                lines.append(
                    f"| {c.field} | " + " | ".join(c.values.get(s, "—") for s in srcs) + " |"
                )
            lines.append("")
        for d in r.catalog_diff:
            lines.append(f"- change vs catalog: {d}")
        for m in r.missing:
            lines.append(f"- missing: {m}")
        for u in r.unmapped:
            lines.append(f"- unmapped: {u}")
        for note in r.notes:
            lines.append(f"- note: {note}")
        lines.append("")
    if clean:
        lines += ["", "## Cards with nothing to report", "", ", ".join(clean), ""]
    return "\n".join(lines).rstrip() + "\n"


def reconcile(paths: DataPaths) -> list[CardReview]:
    reviews, catalog = build_reviews(paths)
    paths.review.mkdir(parents=True, exist_ok=True)
    (paths.review / "REVIEW.md").write_text(
        render_markdown(reviews, paths, catalog), encoding="utf-8", newline="\n"
    )
    payload = [asdict(r) | {"clean": r.clean} for r in reviews]
    (paths.review / "REVIEW.json").write_text(
        json.dumps(payload, indent=2, default=str) + "\n", encoding="utf-8", newline="\n"
    )
    return reviews
