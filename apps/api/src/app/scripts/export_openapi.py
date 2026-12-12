"""Write the OpenAPI schema to packages/api-client/openapi.json WITHOUT starting a server.

Usage: uv run python -m app.scripts.export_openapi [--check]
  --check  exit 1 if the committed file differs (used by the drift check).

Settings are fixed (no .env) so the output is identical on every machine.
"""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

from pydantic import SecretStr

from app.config import REPO_ROOT, Settings
from app.main import create_app

OUTPUT = REPO_ROOT / "packages" / "api-client" / "openapi.json"
# Accounts mode refuses to start without keys. These all-zero placeholders only let the
# app be constructed for schema export; nothing is ever encrypted with them.
_PLACEHOLDER_KEY = SecretStr("A" * 43)


def render() -> str:
    logging.disable(logging.WARNING)
    settings = Settings(
        _env_file=None,
        app_env="test",
        auth_mode="accounts",
        email_enc_master_key=_PLACEHOLDER_KEY,
        email_index_key=_PLACEHOLDER_KEY,
    )
    schema = create_app(settings).openapi()
    return json.dumps(schema, indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str]) -> int:
    content = render()
    if "--check" in argv:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != content:
            print(f"{OUTPUT} is out of date. Run `pnpm gen:client`.", file=sys.stderr)
            return 1
        return 0
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    Path(OUTPUT).write_text(content, encoding="utf-8", newline="\n")
    print(f"Wrote {OUTPUT.relative_to(REPO_ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
