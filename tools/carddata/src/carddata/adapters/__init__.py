"""Source adapters: read one upstream checkout, yield normalized `UpstreamSnapshot`s.

Adapters never read image fields, BIN hints, or anything account-like.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

from carddata.models import UpstreamSnapshot


@dataclass(slots=True)
class AdapterRecord:
    upstream_id: str
    issuer: str | None
    proposed_slug: str
    snapshot: UpstreamSnapshot


Adapter = Callable[[Path, str], Iterator[AdapterRecord]]


def get_adapter(source: str) -> Adapter:
    if source == "opencard":
        from carddata.adapters.opencard import read

        return read
    if source == "benefits":
        from carddata.adapters.benefits import read

        return read
    if source == "openpoints":
        from carddata.adapters.openpoints import read

        return read
    raise KeyError(f"no adapter for source {source!r}")
