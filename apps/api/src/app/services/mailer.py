"""Outgoing email (verification, password reset, account notices).

`Mailer` is the seam: `SmtpMailer` talks to Mailpit locally (any SMTP server later; the
email provider is a pre-launch decision), `MemoryMailer` records messages in tests.
The recipient address is decrypted only inside `send_to_user`, through
`app.services.email_access.email_for_sending` (purpose (a) of PROJECT_BRIEF.md 10.2), and
is never logged.
"""

from __future__ import annotations

import asyncio
import logging
import smtplib
from dataclasses import dataclass, field
from email.message import EmailMessage
from typing import Protocol
from uuid import UUID

from app.config import Settings
from app.security.email_crypto import EncryptedEmail
from app.security.keys import KeyProvider
from app.services.email_access import email_for_sending

log = logging.getLogger(__name__)
SMTP_TIMEOUT_SECONDS = 10


@dataclass(frozen=True, slots=True)
class Mail:
    to: str
    subject: str
    body: str


class Mailer(Protocol):
    async def send(self, mail: Mail) -> None: ...


class SmtpMailer:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _send_sync(self, mail: Mail) -> None:
        s = self.settings
        msg = EmailMessage()
        msg["From"] = s.mail_from
        msg["To"] = mail.to
        msg["Subject"] = mail.subject
        msg.set_content(mail.body)
        with smtplib.SMTP(s.mail_host, s.mail_port, timeout=SMTP_TIMEOUT_SECONDS) as smtp:
            if s.mail_use_tls:
                smtp.starttls()
            if s.mail_username:
                smtp.login(s.mail_username, s.mail_password.get_secret_value())
            smtp.send_message(msg)

    async def send(self, mail: Mail) -> None:
        await asyncio.to_thread(self._send_sync, mail)


@dataclass
class MemoryMailer:
    """Test double: keeps sent messages in memory."""

    sent: list[Mail] = field(default_factory=list)

    async def send(self, mail: Mail) -> None:
        self.sent.append(mail)


async def send_to_user(
    mailer: Mailer,
    enc: EncryptedEmail,
    *,
    user_id: UUID,
    keys: KeyProvider,
    subject: str,
    body: str,
) -> None:
    """Decrypt the user's address (sending purpose only) and send. Failures are logged
    without the address and never surface to the client (enumeration resistance)."""
    to = email_for_sending(enc, user_id=user_id, keys=keys)
    try:
        await mailer.send(Mail(to=to, subject=subject, body=body))
    except OSError, smtplib.SMTPException:
        log.warning("email delivery failed", extra={"user_id": str(user_id)})
