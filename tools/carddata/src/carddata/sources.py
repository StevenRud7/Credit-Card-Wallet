"""Approved upstream datasets and the license policy (PROJECT_BRIEF.md 9.2, 9.6).

Every fetch re-checks the license files. A source is only usable if:
- its license text is recognized as an ALLOWED license (MIT, Apache-2.0, CC BY 4.0, ODbL 1.0), and
- the text contains no non-commercial / "no selling" condition (CC BY-NC, Commons Clause...).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import StrEnum


class LicenseId(StrEnum):
    MIT = "MIT"
    APACHE_2 = "Apache-2.0"
    CC_BY_4 = "CC-BY-4.0"
    # Share-alike database license, accepted on 2026-12-12 (docs/DATA_DECISIONS.md).
    ODBL_1 = "ODbL-1.0"


LICENSE_URLS = {
    LicenseId.MIT: "https://opensource.org/license/mit",
    LicenseId.APACHE_2: "https://www.apache.org/licenses/LICENSE-2.0",
    LicenseId.CC_BY_4: "https://creativecommons.org/licenses/by/4.0/",
    LicenseId.ODBL_1: "https://opendatacommons.org/licenses/odbl/1-0/",
}

LICENSE_NAMES = {
    LicenseId.MIT: "MIT License",
    LicenseId.APACHE_2: "Apache License 2.0",
    LicenseId.CC_BY_4: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
    LicenseId.ODBL_1: "Open Database License (ODbL) v1.0",
}

# Conditions that make a license unusable for a product that may charge later.
FORBIDDEN_TERMS: dict[str, re.Pattern[str]] = {
    "Commons Clause (no selling)": re.compile(r"commons\s+clause", re.I),
    "Non-commercial (e.g. CC BY-NC)": re.compile(r"non-?commercial|\bBY-NC\b", re.I),
    "No-derivatives (e.g. CC BY-ND)": re.compile(r"no-?derivatives|\bBY-ND\b", re.I),
}

_DETECTORS: dict[LicenseId, re.Pattern[str]] = {
    LicenseId.MIT: re.compile(r"\bMIT License\b.*Permission is hereby granted", re.I | re.S),
    LicenseId.APACHE_2: re.compile(r"Apache License,?\s+Version 2\.0", re.I),
    LicenseId.CC_BY_4: re.compile(
        r"Creative Commons Attribution 4\.0 International|CC BY 4\.0", re.I
    ),
    LicenseId.ODBL_1: re.compile(r"Open Database License \(ODbL\)", re.I),
}


def detect_license(text: str) -> LicenseId | None:
    for license_id, pattern in _DETECTORS.items():
        if pattern.search(text):
            return license_id
    return None


def forbidden_terms(text: str) -> list[str]:
    return [name for name, pattern in FORBIDDEN_TERMS.items() if pattern.search(text)]


@dataclass(frozen=True, slots=True)
class LicenseFile:
    path: str  # relative to the repo root
    expected: LicenseId
    covers: str  # what this license applies to


@dataclass(frozen=True, slots=True)
class Source:
    name: str
    repo_url: str
    branch: str
    licenses: tuple[LicenseFile, ...]
    copyright_holder: str
    used_for: str
    # Paths we need (sparse checkout); images are never fetched.
    include: tuple[str, ...]
    approved: bool = True
    rejected_reason: str | None = None
    # Credit line the upstream asks for, shown wherever the data is credited.
    credit_line: str | None = None

    @property
    def data_license(self) -> LicenseFile:
        return self.licenses[-1]


SOURCES: dict[str, Source] = {
    "opencard": Source(
        name="opencard-db",
        repo_url="https://github.com/thedavidweng/opencard-db",
        branch="main",
        licenses=(
            LicenseFile("LICENSE", LicenseId.MIT, "code"),
            LicenseFile("LICENSE-DATA", LicenseId.CC_BY_4, "card data under data/"),
        ),
        copyright_holder="OpenCard DB contributors",
        used_for=(
            "Draft input for US personal card records: names, issuers, networks, fees, "
            "foreign transaction fees, earn rates and caps, sign-up bonuses."
        ),
        include=("/LICENSE", "/LICENSE-DATA", "/README.md", "/data/us/", "/data/issuers.json"),
    ),
    "benefits": Source(
        name="us-credit-card-benefits",
        repo_url="https://github.com/tiepnv2508/us-credit-card-benefits",
        branch="main",
        licenses=(LicenseFile("LICENSE", LicenseId.MIT, "code and data"),),
        copyright_holder="Min Budget LLC and contributors",
        used_for=(
            "Draft input for recurring statement credits and perks (with match keywords), "
            "cross-checking earn rates, fees and sign-up bonuses."
        ),
        include=("/LICENSE", "/README.md", "/cards/", "/data/"),
    ),
    "openpoints": Source(
        name="open-points",
        repo_url="https://github.com/momentmaker/open-points",
        branch="main",
        licenses=(
            LicenseFile("LICENSE", LicenseId.MIT, "code"),
            LicenseFile("LICENSE-DATA", LicenseId.ODBL_1, "data under data/"),
        ),
        copyright_holder="momentmaker and open-points contributors",
        used_for=(
            "Draft input and cross-check for US personal travel cards: annual fees, foreign "
            "transaction fees, earn rates and caps, public sign-up offers, and the dated "
            "history of their changes (sourced from issuer pages and Wayback snapshots); "
            "transfer-partner ratios and issuer application rules as a cross-check."
        ),
        include=(
            "/LICENSE",
            "/LICENSE-DATA",
            "/README.md",
            "/data/us/cards/",
            "/data/us/transfers/",
            "/data/us/rules/",
            "/data/us/programs/",
            "/data/global/programs/",
        ),
        credit_line="Data: open-points (ODbL)",
    ),
    "bonuses": Source(
        name="credit-card-bonuses-api",
        repo_url="https://github.com/andenacitelli/credit-card-bonuses-api",
        branch="master",
        licenses=(LicenseFile("LICENSE", LicenseId.MIT, "code and data"),),
        copyright_holder="Anden Acitelli",
        used_for="(not used)",
        include=("/LICENSE",),
        approved=False,
        rejected_reason=(
            "LICENSE is MIT plus the Commons Clause, which withholds the right to sell a "
            "product whose value derives substantially from the software. Excluded on "
            "2026-12-12 pending an explicit decision (see docs/PROGRESS.md)."
        ),
    ),
}

IMAGE_SUFFIXES = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".bmp",
    ".avif",
    ".heic",
)
