"""`carddata seed`: idempotent upsert of the catalog into Postgres.

- Reference data (issuers, networks, categories, programs + default cpp, issuer rules,
  merchants, attributions) is upserted by slug.
- Cards: by default only verified/retired cards from catalog/; `--include-drafts` also
  seeds drafts (data_status draft/needs_review, so the UI can mark them).
- Effective-dated rows (fees, earn rules, caps, credits, sign-up bonuses) of VERIFIED
  cards are append-only: new rows are inserted, an open row may be closed (valid_to set),
  and an in-place change is an error. Draft cards' rows are simply replaced.
- changelog.yaml entries are inserted once each (keyed by date + card + summary) into
  `data_changelog`, which feeds the public changelog and card holders' in-app notices.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.db.engine import make_sessionmaker
from app.db.mixins import new_id
from app.models import (
    CapGroup,
    Card,
    CardCategoryExclusion,
    CardCredit,
    CardFee,
    CardPointAward,
    Category,
    ChoiceCategoryOption,
    DataAttribution,
    DataChangelog,
    DataSource,
    EarnRule,
    FieldProvenance,
    Issuer,
    IssuerRule,
    Merchant,
    Network,
    PointPoolingRule,
    ProductChangePath,
    RewardProgram,
    RotatingCalendar,
    SignupBonus,
    TransferPartner,
)
from app.models.enums import DataSourceKind
from carddata.catalog import Catalog, load_catalog, load_changelog, load_drafts
from carddata.models import CardFile, ChangelogEntry, DataStatus
from carddata.notices import attributions
from carddata.paths import DataPaths


class SeedError(RuntimeError):
    pass


@dataclass(slots=True)
class SeedReport:
    reference: dict[str, int] = field(default_factory=dict)
    cards: int = 0
    rows_inserted: int = 0
    rows_closed: int = 0
    rows_replaced: int = 0
    changelog_inserted: int = 0
    changelog_skipped: int = 0


async def _upsert(session: AsyncSession, model: Any, slug: str, values: dict[str, Any]) -> Any:
    row = (await session.execute(select(model).where(model.slug == slug))).scalar_one_or_none()
    if row is None:
        row = model(id=new_id(), slug=slug, **values)
        session.add(row)
    else:
        for key, value in values.items():
            setattr(row, key, value)
    return row


async def _seed_reference(
    session: AsyncSession, catalog: Catalog, paths: DataPaths, report: SeedReport
) -> dict[str, dict[str, UUID]]:
    ids: dict[str, dict[str, UUID]] = {
        "issuer": {},
        "network": {},
        "category": {},
        "program": {},
        "merchant": {},
    }
    for i in catalog.issuers.issuers:
        ids["issuer"][i.slug] = (
            await _upsert(session, Issuer, i.slug, {"name": i.name, "website": i.website})
        ).id
    for n in catalog.networks.networks:
        ids["network"][n.slug] = (await _upsert(session, Network, n.slug, {"name": n.name})).id
    for c in catalog.categories.categories:
        ids["category"][c.slug] = (
            await _upsert(
                session,
                Category,
                c.slug,
                {
                    "name": c.name,
                    "description": c.description,
                    "apple_pay_accepted": c.apple_pay_accepted,
                },
            )
        ).id
    await session.flush()
    for c in catalog.categories.categories:
        row = (await session.execute(select(Category).where(Category.slug == c.slug))).scalar_one()
        row.parent_id = ids["category"][c.parent] if c.parent else None
    valuations = {v.program: v for v in catalog.valuations.valuations}
    for p in catalog.programs.programs:
        v = valuations[p.slug]
        ids["program"][p.slug] = (
            await _upsert(
                session,
                RewardProgram,
                p.slug,
                {
                    "name": p.name,
                    "kind": p.kind.value,
                    "issuer_id": ids["issuer"][p.issuer] if p.issuer else None,
                    "is_transferable": p.is_transferable,
                    "default_cpp": v.cpp,
                    "cpp_source": v.source,
                    "cpp_updated_on": v.updated_on,
                    "data_status": v.data_status.value,
                    "household_sharing_scope": (
                        p.household_sharing.scope.value if p.household_sharing else None
                    ),
                    "household_sharing": (
                        p.household_sharing.model_dump(mode="json") if p.household_sharing else None
                    ),
                },
            )
        ).id
    for f in catalog.merchants.values():
        for m in f.merchants:
            ids["merchant"][m.slug] = (
                await _upsert(
                    session,
                    Merchant,
                    m.slug,
                    {
                        "name": m.name,
                        "aliases": m.aliases,
                        "default_category_id": ids["category"][m.default_category],
                        "confidence": m.confidence,
                        "source": m.source,
                    },
                )
            ).id
    for r in catalog.issuer_rules.rules:
        domains = _issuer_domains(catalog, r.issuer)
        source_ids = [await _source_id(session, url, domains) for url in dict.fromkeys(r.sources)]
        await _upsert(
            session,
            IssuerRule,
            r.slug,
            {
                "issuer_id": ids["issuer"][r.issuer],
                "name": r.name,
                "rule_type": r.rule_type.value,
                "params": r.params,
                "scope": r.scope,
                "confidence": r.confidence.value,
                "source_ids": source_ids,
                "last_reviewed_on": r.last_reviewed_on,
                "explanation": r.explanation,
                "data_status": r.data_status.value,
            },
        )
    for a in attributions(paths):
        await _upsert(
            session,
            DataAttribution,
            a.slug,
            {
                "upstream_name": a.upstream_name,
                "repo_url": a.repo_url,
                "copyright_holder": a.copyright_holder,
                "license": a.license,
                "license_url": a.license_url,
                "commit_sha": a.commit_sha,
                "what_was_used": a.what_was_used,
                "modified": a.modified,
                "notes": a.notes,
            },
        )
    report.reference = {k: len(v) for k, v in ids.items()} | {
        "attributions": len(attributions(paths))
    }
    await session.flush()
    return ids


def _identity_fields(row: Any, fields: Sequence[str]) -> tuple[Any, ...]:
    return tuple(getattr(row, f) for f in fields)


async def _sync_rows(
    session: AsyncSession,
    model: Any,
    card: Card,
    desired: list[dict[str, Any]],
    identity: Sequence[str],
    append_only: bool,
    report: SeedReport,
    label: str,
    correction_from: date | None = None,
) -> list[Any]:
    existing = list(
        (await session.execute(select(model).where(model.card_id == card.id))).scalars()
    )
    if not append_only:
        # Rows were cleared beforehand by _clear_card_rows (dependency order).
        rows = [model(id=new_id(), card_id=card.id, **d) for d in desired]
        session.add_all(rows)
        report.rows_inserted += len(rows)
        return rows

    by_identity = {_identity_fields(r, identity): r for r in existing}
    out: list[Any] = []
    for d in desired:
        key = tuple(d[f] for f in identity)
        row = by_identity.get(key)
        if row is None:
            row = model(id=new_id(), card_id=card.id, **d)
            session.add(row)
            report.rows_inserted += 1
        elif correction_from is not None and row.valid_from == correction_from:
            # Same-day correction: rows starting on the card's current verification date
            # belong to that verification and may be fixed in place. Older rows never are.
            changed = False
            for name, value in d.items():
                if getattr(row, name) != value:
                    setattr(row, name, value)
                    changed = True
            report.rows_replaced += 1 if changed else 0
        else:
            for name, value in d.items():
                if name == "valid_to":
                    continue
                if getattr(row, name) != value:
                    raise SeedError(
                        f"{card.slug}: {label} {key} changed in place ({name}: "
                        f"{getattr(row, name)!r} -> {value!r}). Close the old entry (valid_to) "
                        "and add a new one with a later valid_from instead."
                    )
            if row.valid_to != d["valid_to"]:
                if row.valid_to is not None:
                    raise SeedError(
                        f"{card.slug}: {label} {key} is already closed; can't change valid_to"
                    )
                row.valid_to = d["valid_to"]
                report.rows_closed += 1
        out.append(row)
    if correction_from is not None:
        # A same-day correction may also drop rows that belong to that verification.
        kept = {id(r) for r in out}
        for row in existing:
            if id(row) not in kept and row.valid_from == correction_from:
                await session.delete(row)
                report.rows_replaced += 1
    return out


# Children of a card in delete order (earn rules reference cap groups).
_CARD_CHILDREN = (EarnRule, CapGroup, CardFee, CardCredit, SignupBonus, CardPointAward)


async def _clear_card_rows(session: AsyncSession, card_id: Any, report: SeedReport) -> None:
    for model in _CARD_CHILDREN:
        result = await session.execute(delete(model).where(model.card_id == card_id))
        report.rows_replaced += int(getattr(result, "rowcount", 0) or 0)


async def _seed_card(
    session: AsyncSession, spec: CardFile, ids: dict[str, dict[str, UUID]], report: SeedReport
) -> Card:
    def need(kind: str, slug: str | None) -> UUID | None:
        if slug is None:
            return None
        try:
            return ids[kind][slug]
        except KeyError as exc:
            raise SeedError(
                f"{spec.slug}: unknown {kind} {slug!r} (run `carddata validate`)"
            ) from exc

    existing = (
        await session.execute(select(Card).where(Card.slug == spec.slug))
    ).scalar_one_or_none()
    was_verified = existing is not None and existing.data_status == DataStatus.VERIFIED.value
    append_only = was_verified and spec.data_status is DataStatus.VERIFIED
    if spec.program is None:
        raise SeedError(f"{spec.slug}: no reward program")
    card: Card = await _upsert(
        session,
        Card,
        spec.slug,
        {
            "name": spec.name,
            "issuer_id": need("issuer", spec.issuer),
            "network_id": need("network", spec.network),
            "program_id": need("program", spec.program),
            "card_kind": spec.card_kind.value,
            "status": spec.status.value,
            "color": spec.color,
            "public_url": spec.public_url,
            "data_status": spec.data_status.value,
            "last_verified_on": spec.last_verified_on,
            "priority": spec.priority.value,
        },
    )
    await session.flush()
    if not append_only:
        await _clear_card_rows(session, card.id, report)

    caps = await _sync_rows(
        session, CapGroup, card,
        [
            {"key": c.id, "cap_amount_cents": c.amount_cents, "period": c.period.value,
             "rate_after_cap": c.rate_after_cap, "valid_from": c.valid_from, "valid_to": c.valid_to}
            for c in spec.cap_groups
        ],
        ("key", "valid_from"), append_only, report, "cap group", spec.last_verified_on,
    )  # fmt: skip
    await session.flush()

    def cap_id(key: str | None, on: date) -> UUID | None:
        if key is None:
            return None
        for row in caps:
            if (
                row.key == key
                and row.valid_from <= on
                and (row.valid_to is None or on < row.valid_to)
            ):
                return UUID(str(row.id))
        raise SeedError(f"{spec.slug}: no cap group {key!r} in effect on {on}")

    await _sync_rows(
        session, EarnRule, card,
        [
            {"base_or_bonus": "base" if e.match.type.value == "base" else "bonus",
             "multiplier": e.multiplier, "match_type": e.match.type.value,
             "category_id": need("category", e.match.category),
             "merchant_id": need("merchant", e.match.merchant),
             "cap_group_id": cap_id(e.cap_group, e.valid_from),
             "requires_activation": e.requires_activation, "portal_only": e.portal_only,
             "apple_pay_only": e.apple_pay_only,
             "min_transaction_cents": e.min_transaction_cents, "intro_months": e.intro_months,
             "ratio_tiers": [t.model_dump(mode="json") for t in e.ratio_tiers],
             "notes": e.notes, "valid_from": e.valid_from, "valid_to": e.valid_to}
            for e in spec.earn
        ],
        ("match_type", "category_id", "merchant_id", "portal_only", "intro_months",
         "apple_pay_only", "valid_from"),
        append_only, report, "earn rule", spec.last_verified_on,
    )  # fmt: skip
    await _sync_rows(
        session, CardFee, card,
        [
            {"annual_fee_cents": f.annual_fee_cents, "first_year_fee_cents": f.first_year_fee_cents,
             "fx_fee_bps": f.fx_fee_bps, "valid_from": f.valid_from, "valid_to": f.valid_to}
            for f in spec.fees
        ],
        ("valid_from",), append_only, report, "fee", spec.last_verified_on,
    )  # fmt: skip
    await _sync_rows(
        session, CardCredit, card,
        [
            {"key": c.id, "name": c.name, "amount_cents": c.amount_cents,
             "frequency": c.frequency.value, "every_n_years": c.every_n_years,
             "reset_basis": c.reset_basis.value,
             "match_hints": c.match_hints.model_dump(mode="json"),
             "enrollment_required": c.enrollment_required,
             "unlock_spend_cents": c.unlock_spend_cents,
             "valid_from": c.valid_from, "valid_to": c.valid_to}
            for c in spec.credits
        ],
        ("key", "valid_from"), append_only, report, "credit", spec.last_verified_on,
    )  # fmt: skip
    await _sync_rows(
        session, SignupBonus, card,
        [
            {"reward_points": b.reward.points if b.reward else None,
             "reward_cents": b.reward.cents if b.reward else None,
             "program_id": need("program", b.reward.program if b.reward else None),
             "match_multiplier": b.rewards_match.multiplier if b.rewards_match else None,
             "match_days": b.rewards_match.days if b.rewards_match else None,
             "min_spend_cents": b.min_spend_cents, "window_days": b.window_days,
             "extra_conditions": b.conditions, "eligibility_notes": b.eligibility_notes,
             "is_public_offer": b.is_public_offer,
             "valid_from": b.valid_from, "valid_to": b.valid_to}
            for b in spec.signup_bonuses
        ],
        ("is_public_offer", "valid_from"), append_only, report, "sign-up bonus",
        spec.last_verified_on,
    )  # fmt: skip
    await _sync_rows(
        session, CardPointAward, card,
        [
            {"key": a.id, "name": a.name, "program_id": need("program", a.program),
             "points": a.points, "frequency": a.frequency.value,
             "every_n_years": a.every_n_years,
             "reset_basis": a.reset_basis.value, "unlock_spend_cents": a.unlock_spend_cents,
             "notes": a.notes, "valid_from": a.valid_from, "valid_to": a.valid_to}
            for a in spec.point_awards
        ],
        ("key", "valid_from"), append_only, report, "points award", spec.last_verified_on,
    )  # fmt: skip

    # Not effective-dated: replaced wholesale.
    await session.execute(
        delete(CardCategoryExclusion).where(CardCategoryExclusion.card_id == card.id)
    )
    session.add_all(
        CardCategoryExclusion(
            id=new_id(), card_id=card.id, category_id=need("category", x.category),
            merchant_id=need("merchant", x.merchant), note=x.note,
        )
        for x in spec.exclusions
    )  # fmt: skip
    report.cards += 1
    return card


async def _seed_links(
    session: AsyncSession, catalog: Catalog, specs: list[CardFile], ids: dict[str, dict[str, UUID]]
) -> None:
    cards = {c.slug: c.id for c in (await session.execute(select(Card))).scalars()}
    for spec in specs:
        card_id = cards[spec.slug]
        await session.execute(delete(PointPoolingRule).where(PointPoolingRule.card_id == card_id))
        await session.execute(
            delete(ChoiceCategoryOption).where(ChoiceCategoryOption.card_id == card_id)
        )
        for opt in spec.choice_options:
            session.add(
                ChoiceCategoryOption(
                    id=new_id(),
                    card_id=card_id,
                    category_ids=[ids["category"][c] for c in opt.categories],
                    change_frequency=opt.change_frequency.value,
                )
            )
        for p in spec.pooling:
            session.add(
                PointPoolingRule(
                    id=new_id(),
                    card_id=card_id,
                    pools_into_program_id=ids["program"][p.pools_into],
                    requires_any_card_ids=[cards[s] for s in p.requires_any if s in cards],
                    household=p.household,
                )
            )
    await session.execute(delete(ProductChangePath))
    for pc in catalog.product_change_paths.product_change_paths:
        if pc.from_card in cards and pc.to_card in cards:
            session.add(
                ProductChangePath(
                    id=new_id(),
                    from_card_id=cards[pc.from_card],
                    to_card_id=cards[pc.to_card],
                    notes=pc.notes,
                    kind=pc.kind.value,
                    confidence=pc.confidence.value,
                    sources=pc.sources,
                )
            )
    # Program-level reference data with its full history in the YAML: replaced wholesale.
    await session.execute(delete(TransferPartner))
    for t in catalog.transfer_partners.transfer_partners:
        if t.requires_any and not any(s in cards for s in t.requires_any):
            continue  # a card-specific ratio for cards that weren't seeded
        session.add(
            TransferPartner(
                id=new_id(),
                from_program_id=ids["program"][t.from_program],
                to_program_id=ids["program"][t.to_program],
                ratio_from=t.ratio_from,
                ratio_to=t.ratio_to,
                requires_any_card_ids=[cards[s] for s in t.requires_any if s in cards],
                notes=t.notes,
                sources=t.sources,
                valid_from=t.valid_from,
                valid_to=t.valid_to,
            )
        )
    for rot in catalog.rotating.values():
        for entry in rot.cards:
            if entry.card not in cards:
                continue
            row = (
                await session.execute(
                    select(RotatingCalendar).where(
                        RotatingCalendar.card_id == cards[entry.card],
                        RotatingCalendar.year == rot.year,
                        RotatingCalendar.quarter == rot.quarter,
                    )
                )
            ).scalar_one_or_none()
            values = {
                "category_ids": [ids["category"][c] for c in entry.categories],
                "merchant_ids": [ids["merchant"][m] for m in entry.merchants],
                "activation_start": entry.activation_start,
                "activation_deadline": entry.activation_deadline,
            }
            if row is None:
                session.add(
                    RotatingCalendar(
                        id=new_id(),
                        card_id=cards[entry.card],
                        year=rot.year,
                        quarter=rot.quarter,
                        **values,
                    )
                )
            else:
                for k, v in values.items():
                    setattr(row, k, v)


def changelog_entry_key(entry: ChangelogEntry) -> str:
    """Stable identity of a changelog.yaml entry: SHA-256 of date, card slug and summary."""
    raw = f"{entry.date.isoformat()}|{entry.card or ''}|{entry.summary}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def _seed_changelog(session: AsyncSession, paths: DataPaths, report: SeedReport) -> None:
    """Load changelog.yaml into `data_changelog` (insert-only, keyed by `entry_key`).

    Entries for cards that aren't in the database yet are skipped; a later seed picks
    them up once the card is seeded.
    """
    cards = dict((await session.execute(select(Card.slug, Card.id))).all())
    known = set(
        (
            await session.execute(
                select(DataChangelog.entry_key).where(DataChangelog.entry_key.is_not(None))
            )
        ).scalars()
    )
    for entry in load_changelog(paths).entries:
        key = changelog_entry_key(entry)
        if key in known:
            continue
        if entry.card is not None and entry.card not in cards:
            report.changelog_skipped += 1
            continue
        session.add(
            DataChangelog(
                id=new_id(),
                changed_on=entry.date,
                card_id=cards[entry.card] if entry.card is not None else None,
                summary=entry.summary,
                details=entry.details,
                entry_key=key,
            )
        )
        known.add(key)
        report.changelog_inserted += 1


SOURCES_FIELD = "sources"


def _issuer_domains(catalog: Catalog, slug: str) -> tuple[str, ...]:
    issuer = next((i for i in catalog.issuers.issuers if i.slug == slug), None)
    return tuple(issuer.domains) if issuer else ()


async def _source_id(session: AsyncSession, url: str, domains: tuple[str, ...]) -> UUID:
    """The `data_sources` row for a URL (created on first use). Issuer-domain URLs are
    issuer pages; anything else is a reference page."""
    host = urlsplit(url).hostname or ""
    kind = (
        DataSourceKind.ISSUER_PAGE
        if domains and host.endswith(domains)
        else DataSourceKind.REFERENCE_PAGE
    )
    source = (
        await session.execute(
            select(DataSource).where(DataSource.url == url, DataSource.kind == kind)
        )
    ).scalar_one_or_none()
    if source is None:
        source = DataSource(id=new_id(), kind=kind, url=url)
        session.add(source)
        await session.flush()
    return UUID(str(source.id))


async def _seed_sources(
    session: AsyncSession, card: Card, spec: CardFile, catalog: Catalog
) -> None:
    """Store the card's source URLs (shown on the card detail page with their kind)."""
    domains = _issuer_domains(catalog, spec.issuer)
    await session.execute(
        delete(FieldProvenance).where(
            FieldProvenance.entity_type == "card",
            FieldProvenance.entity_id == card.id,
            FieldProvenance.field == SOURCES_FIELD,
        )
    )
    for url in dict.fromkeys(spec.sources):
        session.add(
            FieldProvenance(
                id=new_id(),
                entity_type="card",
                entity_id=card.id,
                field=SOURCES_FIELD,
                source_id=await _source_id(session, url, domains),
                verified_on=spec.last_verified_on,
            )
        )


async def seed(
    paths: DataPaths,
    database_url: str,
    *,
    include_drafts: bool = False,
    card_filter: Callable[[CardFile], bool] | None = None,
) -> SeedReport:
    catalog = load_catalog(paths)
    specs = list(catalog.cards.values())
    if include_drafts:
        specs += [
            card for slug, (_, card) in load_drafts(paths).items() if slug not in catalog.cards
        ]
    if card_filter is not None:
        specs = [s for s in specs if card_filter(s)]
    report = SeedReport()
    engine = create_async_engine(database_url)
    try:
        async with make_sessionmaker(engine)() as session, session.begin():
            ids = await _seed_reference(session, catalog, paths, report)
            seedable: list[CardFile] = []
            for spec in specs:
                if (
                    spec.data_status not in (DataStatus.VERIFIED, DataStatus.RETIRED)
                    and not include_drafts
                ):
                    continue
                if include_drafts and spec.data_status is DataStatus.DRAFT:
                    continue  # incomplete drafts (unknown issuer/program) can't be stored
                card = await _seed_card(session, spec, ids, report)
                await _seed_sources(session, card, spec, catalog)
                seedable.append(spec)
            await session.flush()
            await _seed_links(session, catalog, seedable, ids)
            await _seed_changelog(session, paths, report)
    finally:
        await engine.dispose()
    return report
