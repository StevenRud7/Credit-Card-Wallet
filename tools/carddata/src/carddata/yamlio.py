"""YAML I/O. Round-trip mode keeps comments and key order in hand-edited catalog files."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any

from ruamel.yaml import YAML


def _yaml() -> YAML:
    y = YAML(typ="rt")
    y.preserve_quotes = True
    y.width = 100
    y.indent(mapping=2, sequence=4, offset=2)
    return y


def load(path: Path) -> Any:
    with path.open(encoding="utf-8") as f:
        return _yaml().load(f)


def loads(text: str) -> Any:
    return _yaml().load(text)


def dumps(data: Any) -> str:
    buf = io.StringIO()
    _yaml().dump(data, buf)
    return buf.getvalue()


def dump(data: Any, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(dumps(data), encoding="utf-8", newline="\n")


def plain(data: Any) -> Any:
    """Convert ruamel's commented containers into plain dict/list (for Pydantic)."""
    if isinstance(data, dict):
        return {str(k): plain(v) for k, v in data.items()}
    if isinstance(data, list):
        return [plain(v) for v in data]
    return data
