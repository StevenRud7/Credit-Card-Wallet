"""Accounts-mode business logic: registration, email verification, login, sessions,
password reset, and account deletion (PROJECT_BRIEF.md Section 10.1).

Enumeration resistance: register and request-password-reset answer identically whether
or not the email is known, and login does the same amount of password-hashing work for
unknown emails. Emails are encrypted at rest, looked up only by blind index, and never
logged or stored in audit events.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import (
    AuditEvent,
    AuthSession,
    HouseholdMember,
    OneTimeToken,
    PasswordCredential,
    User,
    UserEmail,
    UserSettings,
    UserStatus,
)
from app.models.enums import SessionClientKind, TokenPurpose
from app.security.blind_index import email_blind_index
from app.security.email_crypto import EncryptedEmail, encrypt_email
from app.security.keys import KeyProvider, decode_key
from app.security.passwords import (
    PasswordProblem,
    burn_verify_time,
    check_password_policy,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.security.tokens import generate_token, hash_token
from app.services.mailer import Mailer, send_to_user

_EMAIL_SHAPE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_EMAIL_LENGTH = 254


class AccountError(Exception):
    """A user-facing failure with a safe, generic message."""

    def __init__(self, status: int, detail: str, **extensions: Any) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.extensions = extensions


INVALID_LOGIN = AccountError(401, "Email or password is incorrect.")
INVALID_LINK = AccountError(400, "This link is invalid or has expired. Request a new one.")


def check_email_shape(email: str) -> str:
    cleaned = email.strip()
    if len(cleaned) > MAX_EMAIL_LENGTH or not _EMAIL_SHAPE.match(cleaned):
        raise AccountError(422, "Enter a valid email address.")
    return cleaned


def check_timezone(name: str) -> str:
    try:
        ZoneInfo(name)
    except ZoneInfoNotFoundError, ValueError:
        raise AccountError(422, "Unknown time zone.") from None
    return name


def check_new_password(password: str) -> None:
    problems = check_password_policy(password)
    if problems:
        messages = {
            PasswordProblem.TOO_SHORT: "Use at least 12 characters.",
            PasswordProblem.TOO_LONG: "Use at most 256 characters.",
            PasswordProblem.TOO_COMMON: "This password is too common. Choose another.",
        }
        raise AccountError(
            422,
            " ".join(messages[p] for p in problems),
            password_problems=[p.value for p in problems],
        )


def summarize_user_agent(user_agent: str | None) -> str | None:
    """A coarse "Browser on OS" label; the raw User-Agent is never stored."""
    if not user_agent:
        return None
    ua = user_agent.lower()
    browser = next(
        (
            name
            for key, name in (
                ("edg/", "Edge"),
                ("firefox/", "Firefox"),
                ("chrome/", "Chrome"),
                ("safari/", "Safari"),
                ("expo", "Mobile app"),
                ("okhttp", "Mobile app"),
            )
            if key in ua
        ),
        "Browser",
    )
    system = next(
        (
            name
            for key, name in (
                ("iphone", "iOS"),
                ("ipad", "iOS"),
                ("android", "Android"),
                ("windows", "Windows"),
                ("mac os", "macOS"),
                ("linux", "Linux"),
            )
            if key in ua
        ),
        None,
    )
    return f"{browser} on {system}" if system else browser


@dataclass(frozen=True, slots=True)
class NewSession:
    token: str
    user: User
    expires_at: datetime


def _encrypted(row: UserEmail) -> EncryptedEmail:
    return EncryptedEmail(
        ciphertext=row.email_ciphertext,
        nonce=row.email_nonce,
        wrapped_key=row.email_wrapped_key,
        key_version=row.email_key_version,
    )


class AccountService:
    def __init__(
        self,
        session: AsyncSession,
        settings: Settings,
        keys: KeyProvider,
        mailer: Mailer,
    ) -> None:
        self.session = session
        self.settings = settings
        self.keys = keys
        self.mailer = mailer
        if settings.email_index_key is None:
            raise RuntimeError("EMAIL_INDEX_KEY is not set (run `pnpm env:init`)")
        self._index_key = decode_key(settings.email_index_key.get_secret_value())

    # ---- helpers ----

    def blind_index(self, email: str) -> bytes:
        return email_blind_index(email, self._index_key)

    def _now(self) -> datetime:
        return datetime.now(UTC)

    def _audit(self, event_type: str, user_id: UUID | None, **metadata: str) -> None:
        self.session.add(
            AuditEvent(user_id=user_id, event_type=event_type, event_metadata=metadata)
        )

    def _link(self, path: str, token: str) -> str:
        return f"{self.settings.web_base_url.rstrip('/')}{path}?token={token}"

    async def _issue_token(self, user_id: UUID, purpose: TokenPurpose, ttl: timedelta) -> str:
        # Only the newest link of a purpose works.
        await self.session.execute(
            update(OneTimeToken)
            .where(
                OneTimeToken.user_id == user_id,
                OneTimeToken.purpose == purpose,
                OneTimeToken.used_at.is_(None),
            )
            .values(used_at=self._now())
        )
        token = generate_token()
        self.session.add(
            OneTimeToken(
                user_id=user_id,
                purpose=purpose,
                token_hash=hash_token(token),
                expires_at=self._now() + ttl,
            )
        )
        return token

    async def _consume_token(self, token: str, purpose: TokenPurpose) -> OneTimeToken:
        row = (
            await self.session.execute(
                select(OneTimeToken).where(
                    OneTimeToken.token_hash == hash_token(token),
                    OneTimeToken.purpose == purpose,
                    OneTimeToken.used_at.is_(None),
                    OneTimeToken.expires_at > self._now(),
                )
            )
        ).scalar_one_or_none()
        if row is None:
            raise INVALID_LINK
        row.used_at = self._now()
        return row

    async def _email_row(self, user_id: UUID) -> UserEmail | None:
        return (
            await self.session.execute(select(UserEmail).where(UserEmail.user_id == user_id))
        ).scalar_one_or_none()

    async def _mail(self, row: UserEmail, subject: str, body: str) -> None:
        await send_to_user(
            self.mailer,
            _encrypted(row),
            user_id=row.user_id,
            keys=self.keys,
            subject=subject,
            body=body,
        )

    # ---- registration and verification ----

    async def register(self, email: str, password: str, display_name: str, timezone: str) -> None:
        """Create an account and send a verification link. If the email is already
        registered, nothing is created and the owner gets a notice instead; the caller
        can't tell the two cases apart."""
        email = check_email_shape(email)
        check_new_password(password)
        check_timezone(timezone)
        index = self.blind_index(email)
        password_hash = hash_password(password)  # always hash: equal work either way

        existing = (
            await self.session.execute(
                select(UserEmail).where(UserEmail.email_blind_index == index)
            )
        ).scalar_one_or_none()
        if existing is not None:
            await self._notify_existing(existing)
            return

        user = User(display_name=display_name.strip(), timezone=timezone)
        self.session.add(user)
        await self.session.flush()
        enc = encrypt_email(email, user.id, self.keys)
        self.session.add_all(
            [
                UserEmail(
                    user_id=user.id,
                    email_ciphertext=enc.ciphertext,
                    email_nonce=enc.nonce,
                    email_wrapped_key=enc.wrapped_key,
                    email_key_version=enc.key_version,
                    email_blind_index=index,
                ),
                PasswordCredential(user_id=user.id, password_hash=password_hash),
                # Every account has one primary household member (it owns the cards).
                HouseholdMember(user_id=user.id, name="Me", is_primary=True),
                UserSettings(user_id=user.id),
            ]
        )
        token = await self._issue_token(
            user.id,
            TokenPurpose.VERIFY_EMAIL,
            timedelta(hours=self.settings.verify_email_ttl_hours),
        )
        self._audit("register", user.id)
        try:
            await self.session.commit()
        except IntegrityError:
            # Registered concurrently with the same email: behave like "already exists".
            await self.session.rollback()
            return
        row = await self._email_row(user.id)
        if row is not None:
            await self._send_verification(row, token)

    async def _notify_existing(self, row: UserEmail) -> None:
        self._audit("register_existing_email", row.user_id)
        await self.session.commit()
        await self._mail(
            row,
            "You already have an account",
            "Someone (hopefully you) tried to create a Rewards Planner account with this "
            "email address, but it already has one.\n\n"
            f"Sign in: {self.settings.web_base_url.rstrip('/')}/login\n"
            f"Forgot your password? {self.settings.web_base_url.rstrip('/')}/forgot-password\n\n"
            "If this wasn't you, you can ignore this email.",
        )

    async def _send_verification(self, row: UserEmail, token: str) -> None:
        hours = self.settings.verify_email_ttl_hours
        await self._mail(
            row,
            "Confirm your email",
            "Welcome to Rewards Planner.\n\n"
            f"Confirm your email address (link valid for {hours} hours):\n"
            f"{self._link('/verify-email', token)}\n\n"
            "If you didn't create an account, you can ignore this email.",
        )

    async def resend_verification(self, user_id: UUID) -> None:
        user = await self.session.get(User, user_id)
        row = await self._email_row(user_id)
        if user is None or row is None or user.email_verified_at is not None:
            return
        token = await self._issue_token(
            user_id,
            TokenPurpose.VERIFY_EMAIL,
            timedelta(hours=self.settings.verify_email_ttl_hours),
        )
        await self.session.commit()
        await self._send_verification(row, token)

    async def verify_email(self, token: str) -> None:
        row = await self._consume_token(token, TokenPurpose.VERIFY_EMAIL)
        user = await self.session.get(User, row.user_id)
        if user is None:
            raise INVALID_LINK
        if user.email_verified_at is None:
            user.email_verified_at = self._now()
        self._audit("email_verified", user.id)
        await self.session.commit()

    # ---- login and sessions ----

    async def login(
        self,
        email: str,
        password: str,
        client_kind: SessionClientKind,
        user_agent: str | None,
        current_token: str | None,
    ) -> NewSession:
        index = self.blind_index(email.strip())
        row = (
            await self.session.execute(
                select(User, PasswordCredential)
                .join(UserEmail, UserEmail.user_id == User.id)
                .join(PasswordCredential, PasswordCredential.user_id == User.id)
                .where(UserEmail.email_blind_index == index)
            )
        ).first()
        if row is None:
            burn_verify_time(password)
            self._audit("login_failed", None, client_kind=client_kind.value)
            await self.session.commit()
            raise INVALID_LOGIN
        user, credential = row
        if not verify_password(credential.password_hash, password) or (
            user.status is not UserStatus.ACTIVE
        ):
            self._audit("login_failed", user.id, client_kind=client_kind.value)
            await self.session.commit()
            raise INVALID_LOGIN
        if needs_rehash(credential.password_hash):
            credential.password_hash = hash_password(password)
        if current_token:
            # Session rotation: a login replaces the session it was made from.
            await self.revoke_token(current_token, commit=False)
        session = await self._new_session(user, client_kind, user_agent)
        self._audit("login", user.id, client_kind=client_kind.value)
        await self.session.commit()
        return session

    async def _new_session(
        self, user: User, client_kind: SessionClientKind, user_agent: str | None
    ) -> NewSession:
        token = generate_token()
        expires_at = self._now() + timedelta(days=self.settings.session_ttl_days)
        self.session.add(
            AuthSession(
                user_id=user.id,
                token_hash=hash_token(token),
                expires_at=expires_at,
                client_kind=client_kind,
                user_agent_summary=summarize_user_agent(user_agent),
            )
        )
        return NewSession(token=token, user=user, expires_at=expires_at)

    async def revoke_token(self, token: str, *, commit: bool = True) -> None:
        await self.session.execute(
            update(AuthSession)
            .where(AuthSession.token_hash == hash_token(token), AuthSession.revoked_at.is_(None))
            .values(revoked_at=self._now())
        )
        if commit:
            await self.session.commit()

    async def logout(self, user_id: UUID, token: str) -> None:
        await self.revoke_token(token, commit=False)
        self._audit("logout", user_id)
        await self.session.commit()

    async def revoke_all_sessions(self, user_id: UUID) -> None:
        await self.session.execute(
            update(AuthSession)
            .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=self._now())
        )

    async def logout_all(self, user_id: UUID) -> None:
        await self.revoke_all_sessions(user_id)
        self._audit("logout_all", user_id)
        await self.session.commit()

    async def session_expiry(self, token: str) -> datetime | None:
        return (
            await self.session.execute(
                select(AuthSession.expires_at).where(AuthSession.token_hash == hash_token(token))
            )
        ).scalar_one_or_none()

    # ---- password reset ----

    async def request_password_reset(self, email: str) -> None:
        """Send a reset link if the email is registered. Same outcome either way."""
        row = (
            await self.session.execute(
                select(UserEmail).where(UserEmail.email_blind_index == self.blind_index(email))
            )
        ).scalar_one_or_none()
        if row is None:
            return
        minutes = self.settings.reset_password_ttl_minutes
        token = await self._issue_token(
            row.user_id, TokenPurpose.RESET_PASSWORD, timedelta(minutes=minutes)
        )
        self._audit("password_reset_requested", row.user_id)
        await self.session.commit()
        await self._mail(
            row,
            "Reset your password",
            f"Reset your Rewards Planner password (link valid for {minutes} minutes):\n"
            f"{self._link('/reset-password', token)}\n\n"
            "If you didn't ask for this, you can ignore this email; your password stays "
            "the same.",
        )

    async def reset_password(self, token: str, new_password: str) -> None:
        check_new_password(new_password)
        row = await self._consume_token(token, TokenPurpose.RESET_PASSWORD)
        credential = (
            await self.session.execute(
                select(PasswordCredential).where(PasswordCredential.user_id == row.user_id)
            )
        ).scalar_one_or_none()
        user = await self.session.get(User, row.user_id)
        if credential is None or user is None:
            raise INVALID_LINK
        credential.password_hash = hash_password(new_password)
        # The link proves control of the mailbox.
        if user.email_verified_at is None:
            user.email_verified_at = self._now()
        # A password change signs out every device.
        await self.revoke_all_sessions(user.id)
        self._audit("password_reset", user.id)
        await self.session.commit()

    # ---- account deletion ----

    async def delete_account(self, user_id: UUID, password: str) -> None:
        credential = (
            await self.session.execute(
                select(PasswordCredential).where(PasswordCredential.user_id == user_id)
            )
        ).scalar_one_or_none()
        if credential is None or not verify_password(credential.password_hash, password):
            raise AccountError(403, "Password is incorrect.")
        # The email goes first and immediately; everything else cascades from users.
        await self.session.execute(delete(UserEmail).where(UserEmail.user_id == user_id))
        await self.session.execute(delete(User).where(User.id == user_id))
        self._audit("account_deleted", None)
        await self.session.commit()
