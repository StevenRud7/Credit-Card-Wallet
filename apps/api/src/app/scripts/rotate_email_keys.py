"""Re-wrap every stored email's data key under the current master key version.

Usage (from apps/api), after adding a new key:
  1. Set EMAIL_ENC_PREVIOUS_KEYS="<old version>:<old key>" (old keys stay readable).
  2. Set EMAIL_ENC_MASTER_KEY=<new key> and EMAIL_ENC_KEY_VERSION=<new version>.
  3. uv run python -m app.scripts.rotate_email_keys
  4. When it reports 0 remaining, remove the old key from EMAIL_ENC_PREVIOUS_KEYS.

Email plaintext is never produced: only data keys are unwrapped and re-wrapped.
"""

from __future__ import annotations

import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.models import MfaTotp, UserEmail
from app.security.email_crypto import EncryptedEmail, rewrap_email_key
from app.security.envelope import rewrap
from app.security.keys import EnvKeyProvider, KeyProvider
from app.services.mfa import PURPOSE as MFA_PURPOSE
from app.services.mfa import sealed_secret

BATCH = 500


async def rotate_email_keys(session: AsyncSession, keys: KeyProvider) -> int:
    """Re-wrap rows not on the current key version. Returns the number re-wrapped."""
    target = keys.current_version()
    rotated = 0
    while True:
        rows = (
            (
                await session.execute(
                    select(UserEmail).where(UserEmail.email_key_version != target).limit(BATCH)
                )
            )
            .scalars()
            .all()
        )
        if not rows:
            return rotated
        for row in rows:
            new = rewrap_email_key(
                EncryptedEmail(
                    ciphertext=row.email_ciphertext,
                    nonce=row.email_nonce,
                    wrapped_key=row.email_wrapped_key,
                    key_version=row.email_key_version,
                ),
                row.user_id,
                keys,
            )
            row.email_wrapped_key = new.wrapped_key
            row.email_key_version = new.key_version
            rotated += 1
        await session.commit()


async def rotate_mfa_keys(session: AsyncSession, keys: KeyProvider) -> int:
    """Re-wrap TOTP secrets' data keys (same master keys as emails). No plaintext."""
    target = keys.current_version()
    rotated = 0
    while True:
        rows = (
            (
                await session.execute(
                    select(MfaTotp).where(MfaTotp.secret_key_version != target).limit(BATCH)
                )
            )
            .scalars()
            .all()
        )
        if not rows:
            return rotated
        for row in rows:
            new = rewrap(sealed_secret(row), MFA_PURPOSE, row.user_id, keys)
            row.secret_wrapped_key = new.wrapped_key
            row.secret_key_version = new.key_version
            rotated += 1
        await session.commit()


async def _main() -> None:
    settings = get_settings()
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as session:
            keys = EnvKeyProvider.from_settings(settings)
            count = await rotate_email_keys(session, keys)
            mfa = await rotate_mfa_keys(session, keys)
        version = settings.email_enc_key_version
        print(f"re-wrapped {count} email key(s) and {mfa} 2FA key(s) to version {version}")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
