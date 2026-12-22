"""`carddata` command line (Typer). Run `uv run carddata --help`."""

from __future__ import annotations

from typing import Annotated

import typer

from carddata import clock
from carddata.paths import data_paths
from carddata.sources import SOURCES

app = typer.Typer(
    help="Card database tooling: fetch, import, reconcile, review, validate, build, seed.",
    no_args_is_help=True,
    pretty_exceptions_show_locals=False,
)

APPROVED = [k for k, s in SOURCES.items() if s.approved]


@app.callback()
def _root() -> None:
    """Card database tooling."""


@app.command()
def fetch(
    source: Annotated[
        list[str] | None, typer.Option("--source", "-s", help=f"One of: {', '.join(APPROVED)}")
    ] = None,
    all_sources: Annotated[bool, typer.Option("--all", help="Fetch every approved source")] = False,
    accept_license_change: Annotated[
        list[str] | None,
        typer.Option(help="Source(s) whose CHANGED license you have reviewed and accept"),
    ] = None,
) -> None:
    """Shallow-fetch approved upstream datasets (no images) and record them in the manifest."""
    from carddata.fetch import FetchError, fetch_source

    keys = APPROVED if all_sources else (source or [])
    if not keys:
        raise typer.BadParameter("pass --source NAME or --all")
    paths = data_paths()
    for key in keys:
        if key not in SOURCES:
            raise typer.BadParameter(f"unknown source {key!r}")
        try:
            result = fetch_source(
                key, paths, accept_license_change=key in (accept_license_change or [])
            )
        except FetchError as exc:
            typer.secho(f"FAILED {key}: {exc}", fg="red", err=True)
            raise typer.Exit(1) from exc
        typer.echo(
            f"fetched {key} @ {result.commit_sha[:12]}; licenses ok "
            f"({', '.join(result.license_hashes)}); images removed: {result.removed_images}"
        )


@app.command("import")
def import_cmd(
    source: Annotated[str, typer.Argument(help=f"One of: {', '.join(APPROVED)}")],
) -> None:
    """Map an upstream source into drafts/ (US personal cards; never touches catalog/)."""
    from carddata.importer import CardImportError, import_source

    if source not in APPROVED:
        raise typer.BadParameter(f"{source!r} is not an approved source")
    try:
        report = import_source(source, data_paths())
    except CardImportError as exc:
        typer.secho(str(exc), fg="red", err=True)
        raise typer.Exit(1) from exc
    typer.echo(
        f"{source}@{report.commit_sha[:12]}: {report.cards} cards, {report.created} new drafts, "
        f"matched by {dict(report.matched_by)}, {sum(report.unmapped.values())} unmapped items "
        f"(see card-data/review/import-{source}.json)"
    )


@app.command()
def reconcile() -> None:
    """Compare sources field by field; write card-data/review/REVIEW.md and REVIEW.json."""
    from carddata.reconcile import reconcile as run

    reviews = run(data_paths())
    conflicts = sum(1 for r in reviews if r.conflicts)
    typer.echo(
        f"{len(reviews)} drafts reviewed: {conflicts} with source conflicts, "
        f"{sum(1 for r in reviews if r.clean)} clean -> card-data/review/REVIEW.md"
    )


@app.command()
def validate(
    skip_golden: Annotated[bool, typer.Option(help="Skip the golden engine scenarios")] = False,
) -> None:
    """Validate every card-data file, references, dates, URLs, credits, golden scenarios."""
    from carddata.validate import validate as run

    result = run(data_paths(), golden=not skip_golden)
    for warning in result.warnings:
        typer.secho(f"warning: {warning}", fg="yellow")
    for error in result.errors:
        typer.secho(f"error: {error}", fg="red", err=True)
    if not result.ok:
        typer.secho(f"validate FAILED with {len(result.errors)} error(s)", fg="red", err=True)
        raise typer.Exit(1)
    typer.secho("validate OK", fg="green")


@app.command()
def build() -> None:
    """Compile verified catalog data into card-data/dist/catalog.json (+ attributions)."""
    from carddata.build import build as run

    out = run(data_paths())
    typer.echo(f"wrote {out}")


@app.command()
def seed(
    include_drafts: Annotated[
        bool, typer.Option(help="Also seed needs_review drafts (development only)")
    ] = False,
    database_url: Annotated[str | None, typer.Option(help="Defaults to DATABASE_URL")] = None,
) -> None:
    """Idempotent upsert of the catalog into Postgres (effective-dated rows never overwritten)."""
    import asyncio

    from app.config import get_settings
    from carddata.seed import SeedError
    from carddata.seed import seed as run

    settings = get_settings()
    if include_drafts and settings.is_production_like:
        raise typer.BadParameter("--include-drafts is not allowed in staging/production")
    try:
        report = asyncio.run(
            run(data_paths(), database_url or settings.database_url, include_drafts=include_drafts)
        )
    except SeedError as exc:
        typer.secho(f"seed FAILED: {exc}", fg="red", err=True)
        raise typer.Exit(1) from exc
    typer.echo(
        f"seeded {report.cards} cards; reference {report.reference}; rows inserted "
        f"{report.rows_inserted}, closed {report.rows_closed}, replaced {report.rows_replaced}; "
        f"changelog entries added {report.changelog_inserted}"
        + (
            f" (skipped {report.changelog_skipped} for cards not seeded yet)"
            if report.changelog_skipped
            else ""
        )
    )


@app.command()
def review(
    slug: Annotated[str, typer.Argument(help="Draft card slug (see review/REVIEW.md)")],
    source: Annotated[
        list[str] | None, typer.Option("--source", help="Issuer page URL used to verify")
    ] = None,
    take: Annotated[
        list[str] | None,
        typer.Option(help="Resolve a conflict non-interactively: 'FIELD=SOURCE'"),
    ] = None,
    yes: Annotated[bool, typer.Option("--yes", "-y", help="Don't ask for confirmation")] = False,
) -> None:
    """Verify a draft against the issuer's website and promote it into catalog/."""

    from carddata.catalog import load_catalog, load_drafts
    from carddata.review import ReviewError, apply_choice, conflicts_for, promote, write_promotion

    paths = data_paths()
    drafts = load_drafts(paths)
    if slug not in drafts:
        raise typer.BadParameter(f"no draft named {slug!r}")
    draft_path, draft = drafts[slug]
    catalog = load_catalog(paths)
    existing = catalog.cards.get(slug)
    today = clock.today()

    typer.secho(
        f"\n{draft.name} ({slug}) - issuer {draft.issuer}, network {draft.network}", bold=True
    )
    typer.echo(
        f"  program: {draft.program}   status: {draft.status.value}   url: {draft.public_url}"
    )
    for fee in draft.fees:
        typer.echo(
            f"  fee: {_money(fee.annual_fee_cents)}/yr "
            f"(first year {_money(fee.first_year_fee_cents)}), "
            f"FX {'n/a' if fee.fx_fee_bps is None else f'{fee.fx_fee_bps / 100:g}%'}"
        )
    for e in draft.earn:
        target = e.match.category or e.match.merchant or ""
        cap = f" cap {e.cap_group}" if e.cap_group else ""
        typer.echo(f"  earn: {e.multiplier}x {e.match.type.value} {target}{cap}")
    for c in draft.credits:
        typer.echo(f"  credit: {c.name} ${c.amount_cents / 100:,.2f} {c.frequency.value}")
    for b in draft.signup_bonuses:
        parts = []
        if b.reward and b.reward.points:
            parts.append(f"{b.reward.points:,} pts")
        elif b.reward:
            parts.append(f"${(b.reward.cents or 0) / 100:,.2f}")
        if b.rewards_match:
            parts.append(
                f"{b.rewards_match.multiplier}x rewards match ({b.rewards_match.days} days)"
            )
        reward = " + ".join(parts)
        typer.echo(
            f"  bonus: {reward} after ${b.min_spend_cents / 100:,.2f} in {b.window_days} days"
        )
    for note in draft.draft_notes:
        typer.secho(f"  note: {note}", fg="yellow")

    choices = dict(item.split("=", 1) for item in (take or []))
    try:
        for conflict in conflicts_for(draft):
            typer.secho(f"\nconflict: {conflict.field}", fg="cyan")
            for src, value in conflict.values.items():
                typer.echo(f"  {src}: {value}")
            pick = choices.get(conflict.field)
            if pick is None and not yes:
                pick = typer.prompt(
                    f"  use which source? ({'/'.join(conflict.values)}, or 'keep')", default="keep"
                )
            if pick and pick != "keep":
                draft = apply_choice(draft, conflict.field, pick, today)

        urls = source or []
        if not urls and not yes:
            urls = [typer.prompt("\nIssuer page URL you verified against")]
        if not yes and not typer.confirm(
            "I verified these terms on the issuer's website. Promote to catalog?", default=False
        ):
            raise typer.Exit(1)
        result = promote(draft, existing, catalog, urls, today)
    except ReviewError as exc:
        typer.secho(f"review FAILED: {exc}", fg="red", err=True)
        raise typer.Exit(1) from exc
    write_promotion(paths, result, draft_path)
    typer.secho(
        f"verified {slug} -> catalog/cards/{result.card.issuer}/{slug}.yaml"
        + (f" ({len(result.changelog)} changelog entries)" if result.changelog else ""),
        fg="green",
    )


@app.command()
def transfers() -> None:
    """Compare catalog/transfer-partners.yaml with open-points' transfer data (read-only)."""
    from carddata.adapters.openpoints_transfers import compare, read_transfers
    from carddata.catalog import load_catalog

    paths = data_paths()
    checkout = paths.upstream / "openpoints"
    if not (checkout / "data" / "us" / "transfers").exists():
        typer.secho("no open-points snapshot: run `carddata fetch --source openpoints`", fg="red")
        raise typer.Exit(1)
    today = clock.today()
    upstream, unmapped = read_transfers(checkout, today)
    report = compare(load_catalog(paths).transfer_partners.transfer_partners, upstream, today)
    for u in report.missing_here:
        typer.echo(f"only upstream: {u.from_program} -> {u.to_program} {u.ratio_from}:{u.ratio_to}")
    for t in report.missing_upstream:
        typer.echo(f"only here: {t.from_program} -> {t.to_program} {t.ratio_from}:{t.ratio_to}")
    for t, u in report.ratio_differs:
        typer.echo(
            f"ratio differs: {t.from_program} -> {t.to_program} here {t.ratio_from}:{t.ratio_to},"
            f" upstream {u.ratio_from}:{u.ratio_to} ({u.ref})"
        )
    for item in unmapped:
        typer.echo(f"unmapped upstream program: {item}")
    typer.echo(
        f"{len(upstream)} upstream partners; {len(report.missing_here)} only upstream, "
        f"{len(report.missing_upstream)} only here, {len(report.ratio_differs)} ratios differ "
        "(Data: open-points (ODbL))"
    )


@app.command()
def notices() -> None:
    """Regenerate THIRD_PARTY_NOTICES.md (card data section) and card-data/ATTRIBUTION.md."""
    from carddata.notices import write_notices

    write_notices(data_paths())
    typer.echo("updated THIRD_PARTY_NOTICES.md and card-data/ATTRIBUTION.md")


@app.command()
def schema() -> None:
    """Export JSON Schemas for every card-data file kind into card-data/schema/."""
    from carddata.schema_export import export_schemas

    for path in export_schemas(data_paths()):
        typer.echo(f"wrote {path.name}")


@app.command("report-stale")
def report_stale(
    days: Annotated[
        int | None,
        typer.Option(help="Override: max days since verification (default: top 7, normal 30)"),
    ] = None,
) -> None:
    """List verified cards that are due for re-verification."""
    from carddata.build import stale_cards

    rows = stale_cards(data_paths(), days)
    if not rows:
        typer.echo("no stale cards")
        return
    for slug, verified, limit in rows:
        typer.echo(f"{slug}: last verified {verified or 'never'} (limit {limit} days)")


@app.command()
def sync(
    no_fetch: Annotated[bool, typer.Option(help="Re-import existing snapshots only")] = False,
) -> None:
    """fetch -> import -> reconcile; writes review/UPSTREAM_CHANGES.md. Never publishes."""
    from carddata.fetch import FetchError
    from carddata.sync import sync as run

    try:
        report = run(data_paths(), fetch=not no_fetch)
    except FetchError as exc:
        typer.secho(f"sync FAILED: {exc}", fg="red", err=True)
        raise typer.Exit(1) from exc
    typer.echo(
        f"{len(report.changed)} changed, {len(report.added)} new, {len(report.removed)} removed "
        "-> card-data/review/UPSTREAM_CHANGES.md"
    )


def _money(cents: int | None) -> str:
    return "n/a" if cents is None else f"${cents / 100:,.2f}"


def main() -> None:
    app()
