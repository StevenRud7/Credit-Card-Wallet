"""Load card-data/ into typed objects (catalog reference files, verified cards, drafts)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from pydantic import BaseModel

from carddata import yamlio
from carddata.models import (
    CardFile,
    CategoriesFile,
    ChangelogFile,
    IssuerRulesFile,
    IssuersFile,
    MerchantsFile,
    NetworksFile,
    ProductChangePathsFile,
    ProgramsFile,
    RotatingFile,
    TransferPartnersFile,
    ValuationsFile,
)
from carddata.paths import DataPaths


def load_model[M: BaseModel](path: Path, model: type[M]) -> M:
    return model.model_validate(yamlio.plain(yamlio.load(path)))


@dataclass(slots=True)
class Catalog:
    issuers: IssuersFile
    networks: NetworksFile
    programs: ProgramsFile
    valuations: ValuationsFile
    categories: CategoriesFile
    issuer_rules: IssuerRulesFile
    transfer_partners: TransferPartnersFile
    product_change_paths: ProductChangePathsFile
    rotating: dict[Path, RotatingFile] = field(default_factory=dict)
    merchants: dict[Path, MerchantsFile] = field(default_factory=dict)
    cards: dict[str, CardFile] = field(default_factory=dict)
    card_paths: dict[str, Path] = field(default_factory=dict)

    @property
    def issuer_slugs(self) -> set[str]:
        return {i.slug for i in self.issuers.issuers}

    @property
    def network_slugs(self) -> set[str]:
        return {n.slug for n in self.networks.networks}

    @property
    def program_slugs(self) -> set[str]:
        return {p.slug for p in self.programs.programs}

    @property
    def category_slugs(self) -> set[str]:
        return {c.slug for c in self.categories.categories}

    @property
    def merchant_slugs(self) -> set[str]:
        return {m.slug for f in self.merchants.values() for m in f.merchants}


def load_catalog(paths: DataPaths) -> Catalog:
    c = paths.catalog
    catalog = Catalog(
        issuers=load_model(c / "issuers.yaml", IssuersFile),
        networks=load_model(c / "networks.yaml", NetworksFile),
        programs=load_model(c / "programs.yaml", ProgramsFile),
        valuations=load_model(c / "valuations.yaml", ValuationsFile),
        categories=load_model(c / "categories.yaml", CategoriesFile),
        issuer_rules=load_model(c / "issuer-rules.yaml", IssuerRulesFile),
        transfer_partners=load_model(c / "transfer-partners.yaml", TransferPartnersFile),
        product_change_paths=load_model(c / "product-change-paths.yaml", ProductChangePathsFile),
    )
    for path in sorted((c / "rotating").glob("*.yaml")):
        catalog.rotating[path] = load_model(path, RotatingFile)
    for path in sorted((c / "merchants").glob("*.yaml")):
        catalog.merchants[path] = load_model(path, MerchantsFile)
    for path in sorted(paths.cards.rglob("*.yaml")):
        card = load_model(path, CardFile)
        catalog.cards[card.slug] = card
        catalog.card_paths[card.slug] = path
    return catalog


def load_drafts(paths: DataPaths) -> dict[str, tuple[Path, CardFile]]:
    drafts: dict[str, tuple[Path, CardFile]] = {}
    if not paths.drafts.exists():
        return drafts
    for path in sorted(paths.drafts.rglob("*.yaml")):
        card = load_model(path, CardFile)
        drafts[card.slug] = (path, card)
    return drafts


def load_changelog(paths: DataPaths) -> ChangelogFile:
    if not paths.changelog.exists():
        return ChangelogFile()
    return load_model(paths.changelog, ChangelogFile)


# Top-level fields always written (even at their default) so files are self-explanatory.
_ALWAYS = ("card_kind", "status", "data_status", "priority")


def write_card(card: CardFile, path: Path) -> None:
    data = card.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
    full = card.model_dump(mode="json")
    for key in _ALWAYS:
        data.setdefault(key, full[key])
    order = list(CardFile.model_fields)
    data = {k: data[k] for k in order if k in data and data[k] not in ([], {})}
    yamlio.dump(data, path)
