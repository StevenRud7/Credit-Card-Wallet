"""Optional TOTP two-factor sign-in (accounts mode; PROJECT_BRIEF.md 10.1).

- Setup: needs the password. A new secret is stored encrypted (envelope encryption,
  `app.security.envelope`) and returned once as an `otpauth://` URI and a manual key.
- Confirm: the first correct code turns 2FA on and returns 10 recovery codes, shown once.
  Only SHA-256 of each code is stored; each works once.
- Verify: the current 30-second step or one either side. The matched step is stored with
  an atomic compare-and-set, so a code is never accepted twice (not even by two requests
  racing each other).
- Disable / new recovery codes: need the password and a code (or a recovery code).

The secret and codes are never logged; log redaction also scrubs their shapes.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditEvent, MfaRecoveryCode, MfaTotp, PasswordCredential, User
from app.security import totp
from app.security.envelope import Sealed, seal, unseal
from app.security.keys import KeyProvider
from app.security.passwords import verify_password

PURPOSE = "mfa_totp"

Notify = Callable[[UUID, str, str], Awaitable[None]]


class MfaError(Exception):
    """A user-facing 2FA failure with a safe message."""

    def __init__(self, status: int, detail: str, **extensions: Any) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.extensions = extensions


WRONG_PASSWORD = MfaError(403, "Password is incorrect.")
WRONG_CODE = MfaError(400, "That code didn't work. Check it and try again.")


@dataclass(frozen=True, slots=True)
class MfaStatus:
    enabled: bool
    pending: bool
    recovery_codes_left: int


@dataclass(frozen=True, slots=True)
class MfaSetup:
    secret: str  # base32 manual-entry key
    otpauth_uri: str


def sealed_secret(row: MfaTotp) -> Sealed:
    return Sealed(
        ciphertext=row.secret_ciphertext,
        nonce=row.secret_nonce,
        wrapped_key=row.secret_wrapped_key,
        key_version=row.secret_key_version,
    )


def account_label(display_name: str) -> str:
    """The account name shown in authenticator apps (no email: it stays encrypted)."""
    cleaned = display_name.replace(":", " ").strip()
    return cleaned[:60] or "Account"


class MfaService:
    def __init__(
        self,
        session: AsyncSession,
        keys: KeyProvider,
        notify: Notify | None = None,
        *,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.session = session
        self.keys = keys
        self._notify = notify
        self._clock = clock

    # ---- helpers ----

    def _now(self) -> datetime:
        return datetime.now(UTC)

    def _time(self) -> float:
        return self._clock() if self._clock is not None else self._now().timestamp()

    def _audit(self, event_type: str, user_id: UUID) -> None:
        self.session.add(AuditEvent(user_id=user_id, event_type=event_type, event_metadata={}))

    async def _row(self, user_id: UUID) -> MfaTotp | None:
        return (
            await self.session.execute(select(MfaTotp).where(MfaTotp.user_id == user_id))
        ).scalar_one_or_none()

    async def _check_password(self, user_id: UUID, password: str) -> None:
        stored = (
            await self.session.execute(
                select(PasswordCredential.password_hash).where(
                    PasswordCredential.user_id == user_id
                )
            )
        ).scalar_one_or_none()
        if stored is None or not verify_password(stored, password):
            self._audit("mfa_password_failed", user_id)
            await self.session.commit()
            raise WRONG_PASSWORD

    async def _send(self, user_id: UUID, subject: str, body: str) -> None:
        if self._notify is not None:
            await self._notify(user_id, subject, body)

    async def _replace_recovery_codes(self, user_id: UUID) -> list[str]:
        await self.session.execute(
            delete(MfaRecoveryCode).where(MfaRecoveryCode.user_id == user_id)
        )
        codes = totp.new_recovery_codes()
        self.session.add_all(
            MfaRecoveryCode(user_id=user_id, code_hash=totp.hash_recovery_code(c)) for c in codes
        )
        return codes

    # ---- queries ----

    async def is_enabled(self, user_id: UUID) -> bool:
        row = await self._row(user_id)
        return row is not None and row.enabled_at is not None

    async def status(self, user_id: UUID) -> MfaStatus:
        row = await self._row(user_id)
        left = await self.session.scalar(
            select(func.count())
            .select_from(MfaRecoveryCode)
            .where(MfaRecoveryCode.user_id == user_id, MfaRecoveryCode.used_at.is_(None))
        )
        enabled = row is not None and row.enabled_at is not None
        return MfaStatus(
            enabled=enabled,
            pending=row is not None and row.enabled_at is None,
            recovery_codes_left=int(left or 0) if enabled else 0,
        )

    # ---- setup ----

    async def begin_setup(self, user_id: UUID, password: str) -> MfaSetup:
        """Start (or restart) enrollment with a fresh secret. 2FA isn't on until confirmed."""
        await self._check_password(user_id, password)
        user = await self.session.get(User, user_id)
        if user is None:
            raise MfaError(404, "Account not found.")
        row = await self._row(user_id)
        if row is not None and row.enabled_at is not None:
            raise MfaError(409, "Two-factor sign-in is already on.")
        secret = totp.new_secret()
        sealed = seal(secret, PURPOSE, user_id, self.keys)
        if row is None:
            row = MfaTotp(user_id=user_id)
            self.session.add(row)
        row.secret_ciphertext = sealed.ciphertext
        row.secret_nonce = sealed.nonce
        row.secret_wrapped_key = sealed.wrapped_key
        row.secret_key_version = sealed.key_version
        row.enabled_at = None
        row.last_used_step = None
        self._audit("mfa_setup_started", user_id)
        await self.session.commit()
        return MfaSetup(
            secret=totp.secret_to_base32(secret),
            otpauth_uri=totp.provisioning_uri(secret, account_label(user.display_name)),
        )

    async def confirm_setup(self, user_id: UUID, code: str) -> list[str]:
        """Turn 2FA on with the first code from the app. Returns the recovery codes."""
        row = await self._row(user_id)
        if row is None or row.enabled_at is not None:
            raise MfaError(409, "Start two-factor setup first.")
        step = totp.match_step(
            unseal(sealed_secret(row), PURPOSE, user_id, self.keys), code, at=self._time()
        )
        if step is None:
            self._audit("mfa_failed", user_id)
            await self.session.commit()
            raise MfaError(
                400,
                "That code didn't match. Check that your phone's clock is set automatically, "
                "then try the newest code.",
            )
        row.enabled_at = self._now()
        row.last_used_step = step
        codes = await self._replace_recovery_codes(user_id)
        self._audit("mfa_enabled", user_id)
        await self.session.commit()
        await self._send(
            user_id,
            "Two-factor sign-in is on",
            "Two-factor sign-in was turned on for your Rewards Planner account. From now on, "
            "signing in asks for a code from your authenticator app.\n\n"
            "If this wasn't you, reset your password right away.",
        )
        return codes

    # ---- verification ----

    async def verify(self, user_id: UUID, code: str) -> str | None:
        """Check a TOTP code or an unused recovery code. Returns "totp", "recovery" or None.

        Both checks are atomic: a TOTP step is claimed with a compare-and-set, and a
        recovery code is marked used in the same statement that finds it.
        """
        row = await self._row(user_id)
        if row is None or row.enabled_at is None:
            return None
        if totp.looks_like_recovery_code(code):
            used = await self.session.execute(
                update(MfaRecoveryCode)
                .where(
                    MfaRecoveryCode.user_id == user_id,
                    MfaRecoveryCode.code_hash == totp.hash_recovery_code(code),
                    MfaRecoveryCode.used_at.is_(None),
                )
                .values(used_at=self._now())
                .returning(MfaRecoveryCode.id)
            )
            return "recovery" if used.first() is not None else None
        secret = unseal(sealed_secret(row), PURPOSE, user_id, self.keys)
        step = totp.match_step(secret, code, at=self._time(), after_step=row.last_used_step)
        if step is None:
            return None
        claimed = await self.session.execute(
            update(MfaTotp)
            .where(
                MfaTotp.id == row.id,
                or_(MfaTotp.last_used_step.is_(None), MfaTotp.last_used_step < step),
            )
            .values(last_used_step=step)
            .returning(MfaTotp.id)
            .execution_options(synchronize_session=False)
        )
        return "totp" if claimed.first() is not None else None

    async def _require_code(self, user_id: UUID, code: str) -> str:
        method = await self.verify(user_id, code)
        if method is None:
            self._audit("mfa_failed", user_id)
            await self.session.commit()
            raise WRONG_CODE
        return method

    async def recovery_codes_left(self, user_id: UUID) -> int:
        return (await self.status(user_id)).recovery_codes_left

    # ---- changes that need the password and a code ----

    async def disable(self, user_id: UUID, password: str, code: str) -> None:
        if not await self.is_enabled(user_id):
            raise MfaError(409, "Two-factor sign-in is already off.")
        await self._check_password(user_id, password)
        await self._require_code(user_id, code)
        await self.session.execute(delete(MfaTotp).where(MfaTotp.user_id == user_id))
        await self.session.execute(
            delete(MfaRecoveryCode).where(MfaRecoveryCode.user_id == user_id)
        )
        self._audit("mfa_disabled", user_id)
        await self.session.commit()
        await self._send(
            user_id,
            "Two-factor sign-in is off",
            "Two-factor sign-in was turned off for your Rewards Planner account. Signing in "
            "now needs only your password.\n\n"
            "If this wasn't you, reset your password and turn two-factor sign-in back on.",
        )

    async def regenerate_recovery_codes(self, user_id: UUID, password: str, code: str) -> list[str]:
        """New recovery codes; the old ones stop working."""
        if not await self.is_enabled(user_id):
            raise MfaError(409, "Turn on two-factor sign-in first.")
        await self._check_password(user_id, password)
        await self._require_code(user_id, code)
        codes = await self._replace_recovery_codes(user_id)
        self._audit("mfa_recovery_codes_replaced", user_id)
        await self.session.commit()
        return codes
