"""Key material providers.

`KeyProvider` is the seam for envelope encryption master keys. In development the
key comes from `.env` (`EnvKeyProvider`); in production a KMS-backed provider will
implement the same protocol (KMS not chosen yet; PROJECT_BRIEF.md Section 10.2).
"""

from __future__ import annotations

import base64
import binascii
from collections.abc import Mapping
from typing import Protocol

from pydantic import SecretStr

from app.config import Settings

MASTER_KEY_BYTES = 32  # AES-256


class KeyProvider(Protocol):
    def current_version(self) -> int:
        """Version used to wrap new data keys."""
        ...

    def master_key(self, version: int) -> bytes:
        """Return the 32-byte master key for `version`. Raises KeyError if unknown."""
        ...


class EnvKeyProvider:
    """Master keys held in process memory (loaded from environment variables)."""

    def __init__(self, keys: Mapping[int, bytes], current_version: int) -> None:
        if current_version not in keys:
            raise ValueError(f"current key version {current_version} has no key")
        for version, key in keys.items():
            if len(key) != MASTER_KEY_BYTES:
                raise ValueError(f"master key v{version} must be exactly 32 bytes")
        self._keys = dict(keys)
        self._current = current_version

    def current_version(self) -> int:
        return self._current

    def master_key(self, version: int) -> bytes:
        return self._keys[version]

    @classmethod
    def from_settings(cls, settings: Settings) -> EnvKeyProvider:
        if settings.email_enc_master_key is None:
            raise RuntimeError("EMAIL_ENC_MASTER_KEY is not set (run `pnpm env:init`)")
        keys = parse_previous_keys(settings.email_enc_previous_keys)
        current = settings.email_enc_key_version
        keys[current] = decode_key(settings.email_enc_master_key.get_secret_value())
        return cls(keys, current)


def parse_previous_keys(value: SecretStr | None) -> dict[int, bytes]:
    """Parse "1:<key>,2:<key>" (older master keys kept while rotating)."""
    text = value.get_secret_value().strip() if value is not None else ""
    keys: dict[int, bytes] = {}
    for item in filter(None, (part.strip() for part in text.split(","))):
        version, sep, key = item.partition(":")
        if not sep or not version.strip().isdigit():
            raise ValueError("EMAIL_ENC_PREVIOUS_KEYS must look like '1:<key>,2:<key>'")
        keys[int(version)] = decode_key(key)
    return keys


def decode_key(value: str) -> bytes:
    """Decode a base64url (or standard base64) key string from configuration."""
    padded = value.strip() + "=" * (-len(value.strip()) % 4)
    try:
        return base64.urlsafe_b64decode(padded.replace("+", "-").replace("/", "_"))
    except (binascii.Error, ValueError) as exc:
        raise ValueError("key is not valid base64") from exc
