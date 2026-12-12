"""Helpers shared by adapters."""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit, urlunsplit

_MARKS = re.compile(r"[®™℠©]")


def clean_name(name: str) -> str:
    """'Chase Freedom Flex® Credit Card' -> 'Chase Freedom Flex'."""
    text = _MARKS.sub("", name)
    text = re.sub(r"\s+credit card$", "", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()


# Words of each issuer's own name, removed from that issuer's card names when matching.
ISSUER_WORDS: dict[str, set[str]] = {
    "amex": {"american", "express", "amex"},
    "capital-one": {"capital", "one", "capitalone"},
    "bank-of-america": {"bank", "of", "america", "boa", "bofa"},
    "us-bank": {"us", "u", "s", "bank", "usbank"},
    "wells-fargo": {"wells", "fargo", "wellsfargo"},
}
_FILLER = {
    "card", "credit", "the", "from", "by", "visa", "mastercard", "signature", "infinite",
    "cash", "rewards", "back",
}  # fmt: skip


def normalized_key(issuer: str | None, name: str) -> str:
    """Comparable card name within an issuer: lowercase words without marks, filler words,
    or the issuer's own name ("Chase Freedom Flex(R) Credit Card" -> "chase:freedom flex")."""
    text = _MARKS.sub("", name).lower().replace("&", " and ").replace("+", " plus ")
    words = re.findall(r"[a-z0-9]+", text)
    own = ISSUER_WORDS.get(issuer or "", set()) | set((issuer or "").split("-"))
    kept = [w for w in words if w not in _FILLER and w not in own]
    return f"{issuer or '?'}:{' '.join(kept)}"


def plain_url(url: str | None) -> str | None:
    """Drop query string and fragment (tracking/affiliate parameters); require https."""
    if not url:
        return None
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    return urlunsplit(("https", parts.netloc, parts.path, "", ""))


def source_urls(urls: object, notes: list[str]) -> list[str]:
    """Plain issuer/reference URLs; affiliate or aggregator links are dropped (ground rule 3)."""
    from carddata.validate import url_problem

    out: list[str] = []
    for raw in urls if isinstance(urls, list) else []:
        url = plain_url(str(raw))
        if url is None:
            continue
        if url_problem(url):
            notes.append(f"dropped aggregator/affiliate source ({urlsplit(url).hostname})")
            continue
        out.append(url)
    return out


def dollars_to_cents(value: object) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int((Decimal(str(value)) * 100).to_integral_value())
    except InvalidOperation:
        return None


def to_decimal(value: object) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


def parse_date(value: object) -> date | None:
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


def slugify(text: str, max_len: int = 48) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", _MARKS.sub("", text).lower()).strip("-")
    return slug[:max_len].strip("-") or "x"
