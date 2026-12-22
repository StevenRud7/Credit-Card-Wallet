"""`carddata validate`: every rule a data change must pass before it can merge.

Errors fail the command; warnings are printed. Checks (PROJECT_BRIEF.md 9.4.5):
- every file parses against its Pydantic model
- referential integrity (issuers, networks, programs, categories, merchants, cap groups,
  cards referenced by pooling / product changes / rotating calendars)
- no overlapping effective-date ranges for the same fee / rule / cap / credit / offer
- verified cards have last_verified_on and at least one source on the issuer's domain
- no image files in card-data/ (outside the git-ignored upstream/ snapshot)
- no URLs with tracking/affiliate parameters or affiliate domains
- every fetched upstream source is credited in THIRD_PARTY_NOTICES.md
- the golden engine scenarios pass
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlsplit

from pydantic import ValidationError

from carddata import yamlio
from carddata.catalog import Catalog, load_catalog, load_drafts
from carddata.fetch import load_manifest
from carddata.models import CardFile, DataStatus, Effective, MatchType, rule_card_slugs
from carddata.paths import REPO_ROOT, DataPaths
from carddata.sources import IMAGE_SUFFIXES

TRACKING_PARAMS = re.compile(
    r"^(utm_.*|ref|referrer|refid|aff|aff_?id|affid|affiliate.*|gclid|fbclid|msclkid|"
    r"irclickid|clickid|click_id|partner.*|subid|sub_id|cjevent|ranMID|ranEAID|ranSiteID)$",
    re.IGNORECASE,
)
AFFILIATE_HOSTS = re.compile(
    r"(^|\.)(anrdoezrs\.net|dpbolvw\.net|jdoqocy\.com|kqzyfj\.com|tkqlhce\.com|"
    r"linksynergy\.com|awin1\.com|prf\.hn|partnerize\.com|impact\.com|sjv\.io|pxf\.io|"
    r"go2cloud\.org|shareasale\.com|avantlink\.com|flexlinks\.com|bankrate\.com|"
    r"creditcards\.com|cardratings\.com)$",
    re.IGNORECASE,
)
URL_RE = re.compile(r"https?://[^\s\"'<>)]+")
GOLDEN_DIR = REPO_ROOT / "apps" / "api" / "tests" / "golden"


@dataclass(slots=True)
class Result:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors


def url_problem(url: str) -> str | None:
    parts = urlsplit(url)
    host = parts.hostname or ""
    if AFFILIATE_HOSTS.search(host):
        return f"affiliate/aggregator domain: {url}"
    for key, _ in parse_qsl(parts.query, keep_blank_values=True):
        if TRACKING_PARAMS.match(key):
            return f"tracking/affiliate parameter {key!r}: {url}"
    return None


def _strings(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from _strings(v)


def _overlaps(entries: Iterable[Effective]) -> bool:
    spans = sorted((e.valid_from, e.valid_to or date.max) for e in entries)
    return any(spans[i][1] > spans[i + 1][0] for i in range(len(spans) - 1))


def _group_overlaps(name: str, items: list[tuple[Any, Effective]]) -> list[str]:
    groups: dict[Any, list[Effective]] = {}
    for key, entry in items:
        groups.setdefault(key, []).append(entry)
    return [
        f"overlapping effective dates for {name} {key}"
        for key, es in groups.items()
        if _overlaps(es)
    ]


def check_card(
    card: CardFile, catalog: Catalog, all_card_slugs: set[str], strict: bool
) -> tuple[list[str], list[str]]:
    """Return (errors, warnings). Drafts (strict=False) get reference problems as warnings."""
    problems: list[str] = []
    warn: list[str] = []
    if card.issuer not in catalog.issuer_slugs:
        problems.append(f"unknown issuer {card.issuer!r}")
    if card.network not in catalog.network_slugs:
        problems.append(f"unknown network {card.network!r}")
    if card.program is None:
        problems.append("no reward program")
    elif card.program not in catalog.program_slugs:
        problems.append(f"unknown program {card.program!r}")
    categories = catalog.category_slugs
    caps = {c.id for c in card.cap_groups}
    for e in card.earn:
        if e.match.category and e.match.category not in categories:
            problems.append(f"earn rule uses unknown category {e.match.category!r}")
        if e.match.merchant and e.match.merchant not in catalog.merchant_slugs:
            problems.append(f"earn rule uses unknown merchant {e.match.merchant!r}")
        if e.cap_group and e.cap_group not in caps:
            problems.append(f"earn rule uses unknown cap group {e.cap_group!r}")
    if not any(e.match.type is MatchType.BASE for e in card.earn):
        problems.append("no base earn rule")
    for x in card.exclusions:
        if x.category and x.category not in categories:
            problems.append(f"exclusion uses unknown category {x.category!r}")
        if x.merchant and x.merchant not in catalog.merchant_slugs:
            problems.append(f"exclusion uses unknown merchant {x.merchant!r}")
    for c in card.credits:
        for cat in c.match_hints.categories:
            if cat not in categories:
                problems.append(f"credit {c.id} hints unknown category {cat!r}")
    for b in card.signup_bonuses:
        if b.reward and b.reward.program and b.reward.program not in catalog.program_slugs:
            problems.append(f"sign-up bonus uses unknown program {b.reward.program!r}")
    for opt in card.choice_options:
        for cat in opt.categories:
            if cat not in catalog.category_slugs:
                problems.append(f"choice option uses unknown category {cat!r}")
    if any(e.match.type is MatchType.CHOICE for e in card.earn) and not card.choice_options:
        problems.append("a choice earn rule needs choice_options (which categories can be picked)")
    choosable = {c for opt in card.choice_options for c in opt.categories}
    for e in card.earn:
        if e.match.type is MatchType.CHOICE and e.match.category not in (None, *choosable):
            problems.append(
                f"choice rule category {e.match.category!r} isn't one of the choice_options"
            )
    for a in card.point_awards:
        if a.program not in catalog.program_slugs:
            problems.append(f"point award {a.id} uses unknown program {a.program!r}")
    for p in card.pooling:
        if p.pools_into not in catalog.program_slugs:
            problems.append(f"pooling into unknown program {p.pools_into!r}")
        for slug in p.requires_any:
            if slug not in all_card_slugs:
                problems.append(f"pooling requires unknown card {slug!r}")

    overlaps = (
        _group_overlaps("fee", [("annual fee", f) for f in card.fees])
        + _group_overlaps(
            "earn rule",
            [
                (
                    (
                        e.match.type.value,
                        e.match.category,
                        e.match.merchant,
                        e.portal_only,
                        e.intro_months,
                        e.apple_pay_only,
                    ),
                    e,
                )
                for e in card.earn
            ],
        )
        + _group_overlaps("cap group", [(c.id, c) for c in card.cap_groups])
        + _group_overlaps("credit", [(c.id, c) for c in card.credits])
        + _group_overlaps("point award", [(a.id, a) for a in card.point_awards])
        + _group_overlaps(
            "public sign-up bonus",
            [("public", b) for b in card.signup_bonuses if b.is_public_offer],
        )
    )
    problems += overlaps

    if card.data_status is DataStatus.VERIFIED:
        issuer = next((i for i in catalog.issuers.issuers if i.slug == card.issuer), None)
        domains = issuer.domains if issuer else []
        if domains and not any(
            (urlsplit(u).hostname or "").endswith(tuple(domains)) for u in card.sources
        ):
            problems.append(f"verified but no source on the issuer's domain ({', '.join(domains)})")
        if not domains:
            warn.append(f"issuer {card.issuer!r} has no domains; can't confirm an issuer source")
    if strict and card.data_status in (DataStatus.DRAFT, DataStatus.NEEDS_REVIEW):
        problems.append(f"catalog cards must be verified or retired (is {card.data_status.value})")
    for url in [*([card.public_url] if card.public_url else []), *card.sources]:
        if problem := url_problem(url):
            problems.append(problem)
    return (problems, warn) if strict else ([], [*warn, *problems])


def _validate_files(paths: DataPaths, result: Result) -> None:
    from carddata.models import FILE_MODELS

    simple = {
        "issuers.yaml": "issuers",
        "networks.yaml": "networks",
        "programs.yaml": "programs",
        "valuations.yaml": "valuations",
        "categories.yaml": "categories",
        "issuer-rules.yaml": "issuer-rules",
        "transfer-partners.yaml": "transfer-partners",
        "product-change-paths.yaml": "product-change-paths",
    }
    for filename, kind in simple.items():
        path = paths.catalog / filename
        if not path.exists():
            result.errors.append(f"missing catalog/{filename}")
            continue
        try:
            FILE_MODELS[kind].model_validate(yamlio.plain(yamlio.load(path)))
        except ValidationError as exc:
            result.errors.append(f"catalog/{filename}: {exc}")
    for path in sorted(paths.catalog.glob("rotating/*.yaml")) + sorted(
        paths.catalog.glob("merchants/*.yaml")
    ):
        kind = "rotating" if path.parent.name == "rotating" else "merchants"
        try:
            FILE_MODELS[kind].model_validate(yamlio.plain(yamlio.load(path)))
        except ValidationError as exc:
            result.errors.append(f"{path.relative_to(paths.root).as_posix()}: {exc}")
    for path in sorted(paths.cards.rglob("*.yaml")) + sorted(paths.drafts.rglob("*.yaml")):
        try:
            CardFile.model_validate(yamlio.plain(yamlio.load(path)))
        except ValidationError as exc:
            result.errors.append(f"{path.relative_to(paths.root).as_posix()}: {exc}")


def _check_catalog(
    catalog: Catalog, drafts: dict[str, tuple[Path, CardFile]], result: Result, paths: DataPaths
) -> None:
    programs = catalog.program_slugs
    issuers = catalog.issuer_slugs
    for p in catalog.programs.programs:
        if p.issuer and p.issuer not in issuers:
            result.errors.append(f"program {p.slug}: unknown issuer {p.issuer!r}")
    valued = {v.program for v in catalog.valuations.valuations}
    for v in catalog.valuations.valuations:
        if v.program not in programs:
            result.errors.append(f"valuation for unknown program {v.program!r}")
    for slug in sorted(programs - valued):
        result.errors.append(f"program {slug!r} has no default valuation")
    parents = {c.slug: c.parent for c in catalog.categories.categories}
    for slug, parent in parents.items():
        if parent and parent not in parents:
            result.errors.append(f"category {slug}: unknown parent {parent!r}")
    all_cards = set(catalog.cards) | set(drafts)
    slugs = [r.slug for r in catalog.issuer_rules.rules]
    for slug in sorted({s for s in slugs if slugs.count(s) > 1}):
        result.errors.append(f"issuer rule {slug}: duplicate slug")
    for r in catalog.issuer_rules.rules:
        if r.issuer not in issuers:
            result.errors.append(f"issuer rule {r.slug}: unknown issuer {r.issuer!r}")
        if r.data_status is DataStatus.VERIFIED and (not r.sources or r.last_reviewed_on is None):
            result.errors.append(
                f"issuer rule {r.slug}: verified needs sources and last_reviewed_on"
            )
        for slug in sorted(rule_card_slugs(r) - all_cards):
            result.errors.append(f"issuer rule {r.slug}: unknown card {slug!r}")
    transfers = catalog.transfer_partners.transfer_partners
    for t in transfers:
        for prog in (t.from_program, t.to_program):
            if prog not in programs:
                result.errors.append(f"transfer partner uses unknown program {prog!r}")
        if t.from_program == t.to_program:
            result.errors.append(f"transfer partner {t.from_program} -> itself")
        for slug in t.requires_any:
            if slug not in catalog.cards:
                result.errors.append(
                    f"transfer {t.from_program} -> {t.to_program}: unknown/unverified card {slug!r}"
                )
    result.errors += _group_overlaps(
        "transfer partner",
        [((t.from_program, t.to_program, tuple(sorted(t.requires_any))), t) for t in transfers],
    )
    seen_paths: set[tuple[str, str]] = set()
    for pc in catalog.product_change_paths.product_change_paths:
        for slug in (pc.from_card, pc.to_card):
            if slug not in catalog.cards:
                result.errors.append(f"product change path uses unknown/unverified card {slug!r}")
        key = (pc.from_card, pc.to_card)
        if pc.from_card == pc.to_card or key in seen_paths:
            result.errors.append(f"product change path {key}: duplicate or to itself")
        seen_paths.add(key)
        issuers_of = {catalog.cards[s].issuer for s in key if s in catalog.cards}
        if len(issuers_of) > 1:
            result.errors.append(f"product change path {key}: cards from different issuers")
    for path, rot in catalog.rotating.items():
        if path.stem != f"{rot.year}-Q{rot.quarter}":
            result.errors.append(f"{path.name}: file name must be {rot.year}-Q{rot.quarter}.yaml")
        for entry in rot.cards:
            if entry.card not in all_cards:
                result.errors.append(f"{path.name}: unknown card {entry.card!r}")
            for cat in entry.categories:
                if cat not in catalog.category_slugs:
                    result.errors.append(f"{path.name}: unknown category {cat!r}")

    for slug, card in catalog.cards.items():
        rel = catalog.card_paths[slug].relative_to(paths.root).as_posix()
        if catalog.card_paths[slug].parent.name != card.issuer:
            result.errors.append(f"{rel}: must live in cards/{card.issuer}/")
        errors, warnings = check_card(card, catalog, all_cards, strict=True)
        result.errors += [f"{rel}: {e}" for e in errors]
        result.warnings += [f"{rel}: {w}" for w in warnings]
    draft_warnings = 0
    for _, card in drafts.values():
        _, warnings = check_card(card, catalog, all_cards, strict=False)
        draft_warnings += len(warnings)
    if draft_warnings:
        result.warnings.append(
            f"drafts: {draft_warnings} open issues across {len(drafts)} drafts "
            "(see review/REVIEW.md)"
        )


def _check_files_and_urls(paths: DataPaths, result: Result) -> None:
    for path in paths.root.rglob("*"):
        rel = path.relative_to(paths.root)
        if rel.parts and rel.parts[0] in ("upstream", "dist"):
            continue
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
            result.errors.append(f"image file not allowed in card-data/: {rel.as_posix()}")
        if path.is_file() and path.suffix in (".yaml", ".yml", ".md", ".json"):
            text = path.read_text(encoding="utf-8", errors="replace")
            for url in URL_RE.findall(text):
                if problem := url_problem(url):
                    result.errors.append(f"{rel.as_posix()}: {problem}")


def _check_notices(paths: DataPaths, result: Result) -> None:
    manifest = load_manifest(paths)
    notices = paths.notices_md.read_text(encoding="utf-8") if paths.notices_md.exists() else ""
    attribution = (
        paths.attribution_md.read_text(encoding="utf-8") if paths.attribution_md.exists() else ""
    )
    for key, src in manifest["sources"].items():
        if src["repo_url"] not in notices or src["commit_sha"] not in notices:
            result.errors.append(
                f"upstream source {key!r} @ {src['commit_sha'][:12]} is not credited in "
                "THIRD_PARTY_NOTICES.md (run `carddata notices`)"
            )
        if src["repo_url"] not in attribution:
            result.errors.append(f"upstream source {key!r} missing from card-data/ATTRIBUTION.md")


def _check_golden(result: Result) -> None:
    from app.domain.scenario import check_scenario, load_scenario

    files = sorted(GOLDEN_DIR.glob("*.yaml"))
    if not files:
        result.errors.append(f"no golden scenarios found in {GOLDEN_DIR}")
    for path in files:
        try:
            failures = check_scenario(load_scenario(yamlio.plain(yamlio.load(path))))
        except Exception as exc:
            result.errors.append(f"golden {path.name}: could not run ({exc})")
            continue
        result.errors += [f"golden {path.name}: {f}" for f in failures]


def _num(value: Any) -> Decimal:
    return Decimal(str(value)).normalize()


def _golden_rule_key(rule: dict[str, Any]) -> tuple[Any, ...]:
    return (
        rule["type"],
        rule.get("category"),
        rule.get("merchant"),
        _num(rule["multiplier"]),
        rule.get("intro_months"),
        rule.get("min_transaction_cents"),
        rule.get("cap_group"),
        tuple(
            sorted((_num(t["min_pct"]), _num(t["multiplier"])) for t in rule.get("ratio_tiers", []))
        ),
    )


def _catalog_rule_keys(card: CardFile, on: date) -> set[tuple[Any, ...]]:
    return {
        (
            e.match.type.value,
            e.match.category,
            e.match.merchant,
            _num(e.multiplier),
            e.intro_months,
            e.min_transaction_cents,
            e.cap_group,
            tuple(sorted((_num(t.min_pct), _num(t.multiplier)) for t in e.ratio_tiers)),
        )
        for e in card.earn
        if e.valid_from <= on and (e.valid_to is None or on < e.valid_to)
    }


def _check_real_card(
    name: str, slug: str, spec: dict[str, Any], catalog: Catalog, on: date
) -> list[str]:
    card = catalog.cards.get(slug)
    if card is None:
        return [f"golden {name}: card {slug!r} is not a verified catalog card"]
    problems: list[str] = []
    keys = _catalog_rule_keys(card, on)
    for rule in spec.get("earn", []):
        if _golden_rule_key(rule) not in keys:
            problems.append(f"golden {name}: {slug} no longer has earn rule {rule}")
    caps = {
        c.id: (c.amount_cents, c.period.value, _num(c.rate_after_cap))
        for c in card.cap_groups
        if c.valid_from <= on and (c.valid_to is None or on < c.valid_to)
    }
    for cap in spec.get("cap_groups", []):
        want = (int(cap["amount_cents"]), cap["period"], _num(cap.get("rate_after_cap", 1)))
        if caps.get(cap["key"]) != want:
            problems.append(f"golden {name}: {slug} cap {cap['key']!r} differs from the catalog")
    calendars = {
        (r.year, r.quarter): next((e for e in r.cards if e.card == slug), None)
        for r in catalog.rotating.values()
    }
    for q in spec.get("rotating", []):
        entry = calendars.get((int(q["year"]), int(q["quarter"])))
        if (
            entry is None
            or set(entry.categories) != set(q.get("categories", []))
            or set(entry.merchants) != set(q.get("merchants", []))
        ):
            quarter = f"{q['year']} Q{q['quarter']}"
            problems.append(f"golden {name}: {slug} rotating {quarter} differs from the catalog")
    return problems


def _check_golden_against_catalog(result: Result, catalog: Catalog) -> None:
    """Golden scenarios that use REAL cards (`catalog: true`) must still describe them:
    every earn rule, cap, rotating quarter and default point value in the scenario has to
    match the verified catalog on the scenario's `as_of` date. A data change that breaks
    one fails validation (and CI) until the scenario is updated on purpose."""
    cpp = {v.program: _num(v.cpp) for v in catalog.valuations.valuations}
    for path in sorted(GOLDEN_DIR.glob("*.yaml")):
        data = yamlio.plain(yamlio.load(path))
        real = {slug: spec for slug, spec in data.get("cards", {}).items() if spec.get("catalog")}
        if not real:
            continue
        name = path.name
        if "as_of" not in data:
            result.errors.append(f"golden {name}: real-card scenarios need an `as_of` date")
            continue
        on = date.fromisoformat(str(data["as_of"]))
        for slug, spec in real.items():
            result.errors += _check_real_card(name, slug, spec, catalog, on)
        for slug, program in data.get("programs", {}).items():
            if slug in cpp and _num(program["cpp"]) != cpp[slug]:
                result.errors.append(
                    f"golden {name}: {slug} is valued at {program['cpp']}¢ but the default is "
                    f"{cpp[slug]}¢"
                )


def validate(paths: DataPaths, *, golden: bool = True) -> Result:
    result = Result()
    _validate_files(paths, result)
    if result.errors:
        return result  # references can't be checked on unparsable files
    catalog = load_catalog(paths)
    drafts = load_drafts(paths)
    _check_catalog(catalog, drafts, result, paths)
    _check_files_and_urls(paths, result)
    _check_notices(paths, result)
    if golden:
        _check_golden(result)
        # Real-card scenarios describe the repository's catalog, not test fixtures.
        if paths.root.resolve() == (REPO_ROOT / "card-data").resolve():
            _check_golden_against_catalog(result, catalog)
    return result
