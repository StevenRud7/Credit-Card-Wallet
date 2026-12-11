"""The rewards engine must stay pure: stdlib + app.domain only (PROJECT_BRIEF.md 8, 18)."""

from __future__ import annotations

import ast
import sys
from pathlib import Path

DOMAIN = Path(__file__).resolve().parents[2] / "src" / "app" / "domain"
STDLIB = set(sys.stdlib_module_names)
FORBIDDEN_STDLIB = {"socket", "sqlite3", "subprocess", "urllib", "http", "asyncio", "os", "io"}


def _imports(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    names: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names += [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.append(node.module)
    return names


def test_domain_imports_only_stdlib_and_itself() -> None:
    offenders = []
    for path in DOMAIN.rglob("*.py"):
        for name in _imports(path):
            top = name.split(".")[0]
            if name == "app.domain" or name.startswith("app.domain."):
                continue
            if top == "__future__" or (top in STDLIB and top not in FORBIDDEN_STDLIB):
                continue
            offenders.append(f"{path.relative_to(DOMAIN)}: {name}")
    assert offenders == []
