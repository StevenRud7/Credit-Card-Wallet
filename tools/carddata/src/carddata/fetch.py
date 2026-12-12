"""`carddata fetch`: shallow, image-free snapshots of approved upstream datasets.

Uses a partial clone (`--filter=blob:none`) with a sparse checkout of only the paths we
need, so image blobs are never downloaded. Records commit SHA, fetch time, and the SHA-256
of every license file in `card-data/upstream/manifest.json` (committed). Fails loudly if a
license changed since the last fetch or isn't an allowed license.
"""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from carddata.paths import DataPaths
from carddata.sources import (
    IMAGE_SUFFIXES,
    SOURCES,
    Source,
    detect_license,
    forbidden_terms,
)


class FetchError(RuntimeError):
    pass


@dataclass(slots=True)
class FetchResult:
    key: str
    commit_sha: str
    license_hashes: dict[str, str] = field(default_factory=dict)
    removed_images: int = 0


def _git(args: list[str], cwd: Path | None = None) -> str:
    proc = subprocess.run(  # noqa: S603 - fixed git argv, no shell
        # Byte-exact checkouts on every OS, so license hashes match everywhere.
        ["git", "-c", "core.autocrlf=false", "-c", "core.eol=lf", *args],  # noqa: S607
        cwd=cwd,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise FetchError(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout.strip()


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_manifest(paths: DataPaths) -> dict[str, Any]:
    if paths.manifest.exists():
        data: dict[str, Any] = json.loads(paths.manifest.read_text(encoding="utf-8"))
        return data
    return {"sources": {}}


def save_manifest(paths: DataPaths, manifest: dict[str, Any]) -> None:
    paths.manifest.parent.mkdir(parents=True, exist_ok=True)
    paths.manifest.write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n"
    )


def check_licenses(
    source: Source,
    checkout: Path,
    previous: dict[str, Any] | None,
    accept_change: bool,
    key: str = "",
) -> dict[str, str]:
    """Verify every license file; return {path: sha256}. Raises FetchError on any problem."""
    hashes: dict[str, str] = {}
    for lic in source.licenses:
        file = checkout / lic.path
        if not file.exists():
            raise FetchError(f"{source.name}: license file {lic.path} is missing")
        text = file.read_text(encoding="utf-8", errors="replace")
        bad = forbidden_terms(text)
        if bad:
            raise FetchError(
                f"{source.name}: {lic.path} contains forbidden terms: {', '.join(bad)}"
            )
        detected = detect_license(text)
        if detected != lic.expected:
            raise FetchError(
                f"{source.name}: {lic.path} is not {lic.expected} (detected: {detected}). "
                "Re-check the license before using this source."
            )
        digest = sha256_file(file)
        old = (previous or {}).get("license_sha256", {}).get(lic.path)
        if old and old != digest and not accept_change:
            raise FetchError(
                f"{source.name}: {lic.path} CHANGED since the last fetch "
                f"({old[:12]} -> {digest[:12]}). Review the new license text, then re-run "
                f"with --accept-license-change {key}."
            )
        hashes[lic.path] = digest
    return hashes


def remove_images(root: Path) -> int:
    removed = 0
    for path in root.rglob("*"):
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
            path.unlink()
            removed += 1
    return removed


def fetch_source(key: str, paths: DataPaths, *, accept_license_change: bool = False) -> FetchResult:
    source = SOURCES[key]
    if not source.approved:
        raise FetchError(f"{source.name} is not approved: {source.rejected_reason}")

    dest = paths.upstream / key
    tmp = paths.upstream / f".{key}.tmp"
    if tmp.exists():
        shutil.rmtree(tmp, onexc=_force_remove)
    tmp.parent.mkdir(parents=True, exist_ok=True)

    _git(
        [
            "clone",
            "--depth=1",
            "--filter=blob:none",
            "--no-checkout",
            f"--branch={source.branch}",
            source.repo_url,
            str(tmp),
        ]
    )
    patterns = [*source.include, *(f"!*{s}" for s in IMAGE_SUFFIXES)]
    _git(["sparse-checkout", "init", "--no-cone"], cwd=tmp)
    _git(["sparse-checkout", "set", "--no-cone", *patterns], cwd=tmp)
    _git(["checkout"], cwd=tmp)
    commit = _git(["rev-parse", "HEAD"], cwd=tmp)

    manifest = load_manifest(paths)
    previous = manifest["sources"].get(key)
    try:
        hashes = check_licenses(source, tmp, previous, accept_license_change, key)
    except FetchError:
        shutil.rmtree(tmp, onexc=_force_remove)
        raise

    removed = remove_images(tmp)  # belt and braces: sparse patterns already exclude them
    shutil.rmtree(tmp / ".git", onexc=_force_remove)
    if dest.exists():
        shutil.rmtree(dest, onexc=_force_remove)
    tmp.rename(dest)

    manifest["sources"][key] = {
        "name": source.name,
        "repo_url": source.repo_url,
        "branch": source.branch,
        "commit_sha": commit,
        "fetched_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
        "licenses": {lic.path: str(lic.expected) for lic in source.licenses},
        "license_sha256": hashes,
    }
    save_manifest(paths, manifest)
    return FetchResult(key, commit, hashes, removed)


def _force_remove(func: Any, path: str, _exc: BaseException) -> None:
    """Windows: git object files are read-only; make writable and retry."""
    Path(path).chmod(0o700)
    func(path)
