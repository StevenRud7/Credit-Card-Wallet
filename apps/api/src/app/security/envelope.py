"""Envelope encryption for small per-user secrets (AES-256-GCM), e.g. TOTP secrets.

The same scheme as email encryption (`app.security.email_crypto`):
1. A random 256-bit data key (DEK) per secret.
2. The secret is encrypted with the DEK. The associated data binds it to its PURPOSE and
   its owner, so a ciphertext can't be moved to another row, user or column.
3. The DEK is wrapped by the `KeyProvider` master key of the current `key_version`.

Key rotation re-wraps DEKs only (`rewrap`); the plaintext is never produced.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from uuid import UUID

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.security.keys import KeyProvider

NONCE_BYTES = 12
DEK_BYTES = 32


@dataclass(frozen=True, slots=True)
class Sealed:
    ciphertext: bytes
    nonce: bytes
    wrapped_key: bytes  # nonce (12 bytes) || AES-GCM(master_key, DEK)
    key_version: int


def _aad(purpose: str, user_id: UUID) -> bytes:
    return f"rp:{purpose}:v1:".encode() + user_id.bytes


def _wrap_aad(purpose: str, user_id: UUID, key_version: int) -> bytes:
    return f"rp:{purpose}_dek:v1:".encode() + user_id.bytes + key_version.to_bytes(4, "big")


def _wrap(dek: bytes, purpose: str, user_id: UUID, keys: KeyProvider, version: int) -> bytes:
    nonce = os.urandom(NONCE_BYTES)
    aad = _wrap_aad(purpose, user_id, version)
    return nonce + AESGCM(keys.master_key(version)).encrypt(nonce, dek, aad)


def _unwrap(sealed: Sealed, purpose: str, user_id: UUID, keys: KeyProvider) -> bytes:
    nonce, wrapped = sealed.wrapped_key[:NONCE_BYTES], sealed.wrapped_key[NONCE_BYTES:]
    master = keys.master_key(sealed.key_version)
    return AESGCM(master).decrypt(nonce, wrapped, _wrap_aad(purpose, user_id, sealed.key_version))


def seal(plaintext: bytes, purpose: str, user_id: UUID, keys: KeyProvider) -> Sealed:
    dek = AESGCM.generate_key(bit_length=DEK_BYTES * 8)
    nonce = os.urandom(NONCE_BYTES)
    ciphertext = AESGCM(dek).encrypt(nonce, plaintext, _aad(purpose, user_id))
    version = keys.current_version()
    return Sealed(
        ciphertext=ciphertext,
        nonce=nonce,
        wrapped_key=_wrap(dek, purpose, user_id, keys, version),
        key_version=version,
    )


def unseal(sealed: Sealed, purpose: str, user_id: UUID, keys: KeyProvider) -> bytes:
    dek = _unwrap(sealed, purpose, user_id, keys)
    return AESGCM(dek).decrypt(sealed.nonce, sealed.ciphertext, _aad(purpose, user_id))


def rewrap(sealed: Sealed, purpose: str, user_id: UUID, keys: KeyProvider) -> Sealed:
    """Re-wrap the data key under the current master key (rotation). No plaintext."""
    target = keys.current_version()
    if sealed.key_version == target:
        return sealed
    dek = _unwrap(sealed, purpose, user_id, keys)
    return Sealed(
        ciphertext=sealed.ciphertext,
        nonce=sealed.nonce,
        wrapped_key=_wrap(dek, purpose, user_id, keys, target),
        key_version=target,
    )
