"""Guard: plain emails may only be decrypted inside `app.services.email_access`.

Scans every module under `src/app` for any reference to `decrypt_email` (import, call,
attribute access, or string mention used for dynamic lookup).
"""

import ast
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2] / "src" / "app"
ALLOWED = {
    APP_DIR / "security" / "email_crypto.py",  # definition
    APP_DIR / "services" / "email_access.py",  # the one sanctioned caller
}
FORBIDDEN_NAME = "decrypt_email"


def _references(tree: ast.AST) -> list[int]:
    lines: list[int] = []
    for node in ast.walk(tree):
        if (
            (isinstance(node, ast.Name) and node.id == FORBIDDEN_NAME)
            or (isinstance(node, ast.Attribute) and node.attr == FORBIDDEN_NAME)
            or (isinstance(node, ast.alias) and FORBIDDEN_NAME in (node.name, node.asname))
            or (
                isinstance(node, ast.Constant)
                and isinstance(node.value, str)
                and FORBIDDEN_NAME in node.value
            )
        ):
            lines.append(getattr(node, "lineno", 0))
    return lines


def test_scanner_detects_references() -> None:
    sample = "from app.security.email_crypto import decrypt_email\nx = m.decrypt_email\n"
    assert len(_references(ast.parse(sample))) == 2


def test_only_email_access_service_decrypts_emails() -> None:
    offenders: list[str] = []
    for path in APP_DIR.rglob("*.py"):
        if path in ALLOWED:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        offenders += [f"{path.relative_to(APP_DIR)}:{n}" for n in _references(tree)]
    assert not offenders, (
        "decrypt_email may only be used in app/services/email_access.py; found in: "
        + ", ".join(offenders)
    )
