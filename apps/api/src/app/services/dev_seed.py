"""Seed the local development user (AUTH_MODE=dev_local). Idempotent."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import HouseholdMember, User, UserSettings

DEV_DISPLAY_NAME = "Local Dev"
DEV_TIMEZONE = "America/New_York"


async def seed_dev_user(session: AsyncSession) -> UUID:
    """Ensure the dev-local user, its primary household member, and settings exist.

    The dev user is an admin so admin pages can be exercised locally.
    Returns the dev user's id. Safe to run any number of times.
    """
    user = (
        await session.execute(select(User).where(User.is_dev_local_user.is_(True)))
    ).scalar_one_or_none()
    if user is None:
        user = User(
            display_name=DEV_DISPLAY_NAME,
            is_dev_local_user=True,
            is_admin=True,
            timezone=DEV_TIMEZONE,
        )
        session.add(user)
        await session.flush()

    has_primary = (
        await session.execute(
            select(HouseholdMember.id).where(
                HouseholdMember.user_id == user.id, HouseholdMember.is_primary.is_(True)
            )
        )
    ).first()
    if has_primary is None:
        session.add(HouseholdMember(user_id=user.id, name="Me", is_primary=True))

    has_settings = (
        await session.execute(select(UserSettings.id).where(UserSettings.user_id == user.id))
    ).first()
    if has_settings is None:
        session.add(UserSettings(user_id=user.id))

    await session.commit()
    return user.id
