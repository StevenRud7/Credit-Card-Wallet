"""Public data changelog and the signed-in user's card-data notices (brief 4.6)."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any, cast
from uuid import UUID

from fastapi import APIRouter, Query

from app.auth.dependencies import CurrentUserDep
from app.content import disclaimers
from app.db.session import DbSession
from app.errors import ProblemError
from app.models import Notification
from app.schemas.reports import (
    SLUG_PATTERN,
    ChangelogEntryOut,
    ChangelogResponse,
    NamedRef,
    NoticeKind,
    NoticeOut,
    NoticesReadResponse,
    NoticesResponse,
)
from app.services.changelog import (
    NOTICE_KIND,
    NOTICE_KINDS,
    NoticeError,
    NoticeService,
    public_changelog,
)

router = APIRouter(tags=["changelog"])


@router.get("/changelog", operation_id="getChangelog")
async def get_changelog(
    session: DbSession,
    card: Annotated[str | None, Query(max_length=150, pattern=SLUG_PATTERN)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> ChangelogResponse:
    """Card data changes, newest first ("Amex Gold dining rate changed on <date>")."""
    rows, total = await public_changelog(session, card_slug=card, limit=limit, offset=offset)
    return ChangelogResponse(
        entries=[
            ChangelogEntryOut(
                id=entry.id,
                changed_on=entry.changed_on,
                card=NamedRef(slug=c.slug, name=c.name) if c is not None else None,
                summary=entry.summary,
                details=entry.details,
            )
            for entry, c in rows
        ],
        total=total,
        disclaimer=disclaimers.VERIFY_WITH_ISSUER,
    )


def _text(payload: dict[str, Any], key: str) -> str | None:
    value = payload.get(key)
    return value if isinstance(value, str) else None


def _notice(n: Notification) -> NoticeOut:
    payload = n.payload or {}
    slug, name, changed = (
        _text(payload, "card_slug"),
        _text(payload, "card_name"),
        _text(payload, "changed_on"),
    )
    due = _text(payload, "due_on")
    return NoticeOut(
        id=n.id,
        kind=cast(NoticeKind, n.kind if n.kind in NOTICE_KINDS else NOTICE_KIND),
        card=NamedRef(slug=slug, name=name) if slug and name else None,
        changed_on=date.fromisoformat(changed) if changed else None,
        summary=_text(payload, "summary") or "",
        created_at=n.created_at,
        read_at=n.read_at,
        title=_text(payload, "title"),
        href=_text(payload, "href"),
        due_on=date.fromisoformat(due) if due else None,
    )


@router.get("/me/notices", operation_id="getNotices", tags=["me"])
async def get_notices(user: CurrentUserDep, session: DbSession) -> NoticesResponse:
    """Changes to cards in your wallet and your reminders (newest first), with how many
    are unread."""
    notices = await NoticeService(session, user.id).list()
    return NoticesResponse(
        unread_count=notices.unread_count, notices=[_notice(n) for n in notices.notices]
    )


@router.post("/me/notices/read-all", operation_id="markAllNoticesRead", tags=["me"])
async def mark_all_read(user: CurrentUserDep, session: DbSession) -> NoticesReadResponse:
    return NoticesReadResponse(unread_count=await NoticeService(session, user.id).mark_all_read())


@router.post("/me/notices/{notice_id}/read", operation_id="markNoticeRead", tags=["me"])
async def mark_read(
    notice_id: UUID, user: CurrentUserDep, session: DbSession
) -> NoticesReadResponse:
    try:
        unread = await NoticeService(session, user.id).mark_read(notice_id)
    except NoticeError as exc:
        raise ProblemError(exc.status, exc.detail) from exc
    return NoticesReadResponse(unread_count=unread)
