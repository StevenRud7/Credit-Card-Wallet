"""The ONLY code path allowed to decrypt a user's email (PROJECT_BRIEF.md Section 10.2).

Two purposes are allowed:
(a) sending an email to the user (verification, reset, monthly report), and
(b) showing users their OWN email in account settings.

`tests/security/test_email_access_guard.py` fails if `decrypt_email` is referenced from
any other module. Never log, return in errors, or pass the decrypted value to analytics.
"""

from __future__ import annotations

from uuid import UUID

from app.security.email_crypto import EncryptedEmail, decrypt_email
from app.security.keys import KeyProvider


def email_for_sending(enc: EncryptedEmail, *, user_id: UUID, keys: KeyProvider) -> str:
    """Purpose (a): only the mail-sending service may call this."""
    return decrypt_email(enc, user_id, keys)


def email_for_own_settings(
    enc: EncryptedEmail, *, owner_user_id: UUID, requesting_user_id: UUID, keys: KeyProvider
) -> str:
    """Purpose (b): the requester must be the owner."""
    if requesting_user_id != owner_user_id:
        raise PermissionError("users may only read their own email")
    return decrypt_email(enc, owner_user_id, keys)
