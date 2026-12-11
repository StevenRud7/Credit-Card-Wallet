"""Envelope encryption for email addresses at rest (AES-256-GCM).

For each email:
1. Generate a random 256-bit data key (DEK).
2. Encrypt the email with the DEK (AES-GCM, random 96-bit nonce). The associated data
   binds the ciphertext to its owner, so ciphertexts can't be swapped between rows.
3. Wrap (encrypt) the DEK with the master key of the current `key_version`.

Rotating the master key only re-wraps DEKs (`rewrap_email_key`); the email
ciphertext itself does not change.

IMPORTANT: `decrypt_email` may only be called from `app.services.email_access`.
A test enforces this (tests/security/test_email_access_guard.py).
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
class EncryptedEmail:
    ciphertext: bytes
    nonce: bytes
    wrapped_key: bytes  # nonce (12 bytes) || AES-GCM(master_key, DEK)
    key_version: int


def _aad(user_id: UUID) -> bytes:
    return b"rp:user_email:v1:" + user_id.bytes


def _wrap_aad(user_id: UUID, key_version: int) -> bytes:
    return b"rp:user_email_dek:v1:" + user_id.bytes + key_version.to_bytes(4, "big")


def _wrap(dek: bytes, user_id: UUID, keys: KeyProvider, version: int) -> bytes:
    nonce = os.urandom(NONCE_BYTES)
    wrapped = AESGCM(keys.master_key(version)).encrypt(nonce, dek, _wrap_aad(user_id, version))
    return nonce + wrapped


def _unwrap(enc: EncryptedEmail, user_id: UUID, keys: KeyProvider) -> bytes:
    nonce, wrapped = enc.wrapped_key[:NONCE_BYTES], enc.wrapped_key[NONCE_BYTES:]
    master = keys.master_key(enc.key_version)
    return AESGCM(master).decrypt(nonce, wrapped, _wrap_aad(user_id, enc.key_version))


def encrypt_email(email: str, user_id: UUID, keys: KeyProvider) -> EncryptedEmail:
    """Encrypt an email for storage. The caller stores all four fields."""
    dek = AESGCM.generate_key(bit_length=DEK_BYTES * 8)
    nonce = os.urandom(NONCE_BYTES)
    ciphertext = AESGCM(dek).encrypt(nonce, email.encode("utf-8"), _aad(user_id))
    version = keys.current_version()
    return EncryptedEmail(
        ciphertext=ciphertext,
        nonce=nonce,
        wrapped_key=_wrap(dek, user_id, keys, version),
        key_version=version,
    )


def decrypt_email(enc: EncryptedEmail, user_id: UUID, keys: KeyProvider) -> str:
    """Decrypt a stored email. RESTRICTED: only `app.services.email_access` may call this."""
    dek = _unwrap(enc, user_id, keys)
    return AESGCM(dek).decrypt(enc.nonce, enc.ciphertext, _aad(user_id)).decode("utf-8")


def rewrap_email_key(enc: EncryptedEmail, user_id: UUID, keys: KeyProvider) -> EncryptedEmail:
    """Re-wrap the data key under the current master key version (key rotation).

    The email plaintext is never produced here; only the DEK is unwrapped and re-wrapped.
    """
    target = keys.current_version()
    if enc.key_version == target:
        return enc
    dek = _unwrap(enc, user_id, keys)
    return EncryptedEmail(
        ciphertext=enc.ciphertext,
        nonce=enc.nonce,
        wrapped_key=_wrap(dek, user_id, keys, target),
        key_version=target,
    )
