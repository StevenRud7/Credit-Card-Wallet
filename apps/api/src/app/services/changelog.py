"""Public data changelog and in-app notices for card holders (PROJECT_BRIEF.md 4.6).

`carddata seed` loads card-data/changelog.yaml into `data_changelog`. The public
changelog lists entries for cards users can see (verified or retired) and general entries.

Notices (the in-app inbox) list card data changes and reminders (services/reminders.py,
created by the daily reminder jobs).

Card data change notices: someone who holds an affected card (open in their wallet) gets
one notice per changelog entry dated on or after the day they added the card, within the last
`NOTICE_WINDOW_DAYS`. Notices are created lazily when the user's notices are read
(`sync`), with a per-user dedupe key, so no background job has to fan out to every user
and a notice is never created twice.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import Date, cast, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.mixins import new_id
from app.domain.reminders import ReminderKind
from app.models import Card, DataChangelog, Notification, UserCard
from app.models.enums import DataStatus, UserCardStatus
from app.repositories.reports import NotificationRepository

PUBLIC_CARD_STATUSES = (DataStatus.VERIFIED, DataStatus.RETIRED)
NOTICE_KIND = "card_data_change"
# Every kind the notices inbox lists: card data changes and reminders (services/reminders).
NOTICE_KINDS: tuple[str, ...] = (NOTICE_KIND, *(k.value for k in ReminderKind))
NOTICE_WINDOW_DAYS = 180
MAX_NOTICES = 50


class NoticeError(Exception):
    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


async def public_changelog(
    session: AsyncSession, *, card_slug: str | None, limit: int, offset: int
) -> tuple[Sequence[tuple[DataChangelog, Card | None]], int]:
    stmt = (
        select(DataChangelog, Card)
        .outerjoin(Card, Card.id == DataChangelog.card_id)
        .where(or_(DataChangelog.card_id.is_(None), Card.data_status.in_(PUBLIC_CARD_STATUSES)))
    )
    if card_slug is not None:
        stmt = stmt.where(Card.slug == card_slug)
    total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
    result = await session.execute(
        stmt.order_by(DataChangelog.changed_on.desc(), DataChangelog.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return result.all(), int(total or 0)


def dedupe_key(entry_id: UUID) -> str:
    return f"changelog:{entry_id}"


@dataclass(frozen=True, slots=True)
class Notices:
    unread_count: int
    notices: Sequence[Notification]


class NoticeService:
    def __init__(self, session: AsyncSession, user_id: UUID) -> None:
        self.session = session
        self.user_id = user_id
        self.repo = NotificationRepository(session, user_id)

    def _now(self) -> datetime:
        return datetime.now(UTC)

    async def sync(self, today: date | None = None) -> int:
        """Create notices for changes to cards the user holds. Returns how many were new."""
        today = today or self._now().date()
        held = (
            select(UserCard.card_id, func.min(cast(UserCard.created_at, Date)).label("added_on"))
            .where(UserCard.user_id == self.user_id, UserCard.status == UserCardStatus.OPEN)
            .group_by(UserCard.card_id)
            .subquery("held")
        )
        result = await self.session.execute(
            select(DataChangelog, Card)
            .join(Card, Card.id == DataChangelog.card_id)
            .join(held, held.c.card_id == DataChangelog.card_id)
            .where(
                DataChangelog.changed_on >= held.c.added_on,
                DataChangelog.changed_on >= today - timedelta(days=NOTICE_WINDOW_DAYS),
                Card.data_status.in_(PUBLIC_CARD_STATUSES),
            )
        )
        entries = result.all()
        if not entries:
            return 0
        known = await self.repo.existing_keys([dedupe_key(e.id) for e, _ in entries])
        rows: list[dict[str, Any]] = [
            {
                "id": new_id(),
                "user_id": self.user_id,
                "kind": NOTICE_KIND,
                "dedupe_key": dedupe_key(entry.id),
                "payload": {
                    "changelog_id": str(entry.id),
                    "card_slug": card.slug,
                    "card_name": card.name,
                    "changed_on": entry.changed_on.isoformat(),
                    "summary": entry.summary,
                },
            }
            for entry, card in entries
            if dedupe_key(entry.id) not in known
        ]
        if not rows:
            return 0
        # A concurrent sync may insert the same notice: the unique key makes that a no-op.
        await self.session.execute(
            insert(Notification)
            .values(rows)
            .on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
        )
        await self.session.commit()
        return len(rows)

    async def list(self) -> Notices:
        await self.sync()
        return Notices(
            unread_count=await self.repo.unread_count(NOTICE_KINDS),
            notices=await self.repo.recent(NOTICE_KINDS, MAX_NOTICES),
        )

    async def mark_read(self, notice_id: UUID) -> int:
        notice = await self.repo.get(notice_id)
        if notice is None or notice.kind not in NOTICE_KINDS:
            raise NoticeError(404, "Notice not found.")
        await self.repo.mark_read(NOTICE_KINDS, self._now(), notice_id)
        await self.session.commit()
        return await self.repo.unread_count(NOTICE_KINDS)

    async def mark_all_read(self) -> int:
        await self.repo.mark_read(NOTICE_KINDS, self._now())
        await self.session.commit()
        return await self.repo.unread_count(NOTICE_KINDS)
