"""Money/decimal types, CHECK constraints, the dev seed, and the SQL session store."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dev_local import DevLocalAuthProvider
from app.auth.session_store import SqlSessionStore
from app.models import (
    AuthSession,
    CapGroup,
    HouseholdMember,
    RewardProgram,
    Transaction,
    User,
    UserSettings,
)
from app.models.enums import (
    CapPeriod,
    CategorySource,
    SessionClientKind,
    TransactionSource,
    UserStatus,
)
from app.security.tokens import generate_token, hash_token
from app.services.dev_seed import seed_dev_user
from tests.db.conftest import TODAY, make_catalog, make_user

pytestmark = pytest.mark.db

SKIP = {"skip_user_scope_check": True}


async def test_cents_are_bigint_and_exact(session: AsyncSession) -> None:
    catalog = await make_catalog(session)
    user, member = await make_user(session, "u")
    huge = 9_000_000_000_000_00  # $9 trillion: beyond 32-bit, exact as BIGINT
    session.add(
        Transaction(
            user_id=user,
            member_id=member,
            occurred_on=TODAY,
            amount_cents=huge,
            merchant_text="Big",
            category_id=catalog.category.id,
            category_source=CategorySource.USER,
            source=TransactionSource.MANUAL,
        )
    )
    await session.commit()
    stored = (
        await session.execute(select(Transaction.amount_cents).where(Transaction.user_id == user))
    ).scalar_one()
    assert stored == huge
    assert isinstance(stored, int)


async def test_rates_are_exact_decimals(session: AsyncSession) -> None:
    catalog = await make_catalog(session)
    catalog.program.default_cpp = Decimal("1.234567")
    session.add(
        CapGroup(
            card_id=catalog.card.id,
            key="q",
            cap_amount_cents=150000,
            period=CapPeriod.QUARTER,
            rate_after_cap=Decimal("0.1"),
            valid_from=TODAY,
        )
    )
    await session.commit()
    session.expire_all()
    cpp = (
        await session.execute(
            select(RewardProgram.default_cpp).where(RewardProgram.slug == "test-points")
        )
    ).scalar_one()
    rate = (await session.execute(select(CapGroup.rate_after_cap))).scalar_one()
    assert cpp == Decimal("1.234567")
    assert isinstance(cpp, Decimal)
    assert rate + rate + rate == Decimal("0.3")  # would be 0.30000000000000004 as float


async def test_check_constraints(session: AsyncSession) -> None:
    catalog = await make_catalog(session)
    user, member = await make_user(session, "u")
    await session.commit()
    card_id, category_id = catalog.card.id, catalog.category.id
    session.add(
        Transaction(
            user_id=user,
            member_id=member,
            occurred_on=TODAY,
            amount_cents=0,
            merchant_text="Zero",
            category_id=category_id,
            category_source=CategorySource.USER,
            source=TransactionSource.MANUAL,
        )
    )
    with pytest.raises(IntegrityError, match="amount_non_zero"):
        await session.commit()
    await session.rollback()

    session.add(
        CapGroup(
            card_id=card_id,
            key="bad",
            cap_amount_cents=100,
            period=CapPeriod.MONTH,
            rate_after_cap=Decimal(1),
            valid_from=TODAY,
            valid_to=TODAY - timedelta(days=1),
        )
    )
    with pytest.raises(IntegrityError, match="valid_range"):
        await session.commit()


async def test_one_primary_member_per_user(session: AsyncSession) -> None:
    user, _ = await make_user(session, "u")
    session.add(HouseholdMember(user_id=user, name="dup", is_primary=True))
    with pytest.raises(IntegrityError, match="one_primary"):
        await session.flush()


async def test_seed_dev_user_is_idempotent(session: AsyncSession) -> None:
    first = await seed_dev_user(session)
    second = await seed_dev_user(session)
    assert first == second

    users = (await session.execute(select(func.count()).select_from(User))).scalar_one()
    members = (
        await session.execute(
            select(func.count())
            .select_from(HouseholdMember)
            .where(HouseholdMember.user_id == first)
        )
    ).scalar_one()
    settings = (
        await session.execute(
            select(func.count()).select_from(UserSettings).where(UserSettings.user_id == first)
        )
    ).scalar_one()
    assert (users, members, settings) == (1, 1, 1)

    from starlette.requests import HTTPConnection

    current = await DevLocalAuthProvider().authenticate(
        HTTPConnection({"type": "http", "headers": []}), session
    )
    assert current is not None
    assert current.id == first
    assert current.is_admin


async def test_sql_session_store(session: AsyncSession) -> None:
    user_id, _ = await make_user(session, "u")
    now = datetime.now(UTC)
    tokens = {name: generate_token() for name in ("live", "revoked", "expired")}
    session.add_all(
        [
            AuthSession(
                user_id=user_id,
                token_hash=hash_token(tokens["live"]),
                expires_at=now + timedelta(days=1),
                client_kind=SessionClientKind.WEB,
            ),
            AuthSession(
                user_id=user_id,
                token_hash=hash_token(tokens["revoked"]),
                expires_at=now + timedelta(days=1),
                revoked_at=now,
                client_kind=SessionClientKind.MOBILE,
            ),
            AuthSession(
                user_id=user_id,
                token_hash=hash_token(tokens["expired"]),
                expires_at=now - timedelta(seconds=1),
                client_kind=SessionClientKind.WEB,
            ),
        ]
    )
    await session.commit()

    store = SqlSessionStore()
    live = await store.resolve(session, hash_token(tokens["live"]))
    assert live is not None
    assert live.id == user_id
    assert await store.resolve(session, hash_token(tokens["revoked"])) is None
    assert await store.resolve(session, hash_token(tokens["expired"])) is None
    assert await store.resolve(session, hash_token(generate_token())) is None

    user = (await session.execute(select(User).where(User.id == user_id))).scalar_one()
    user.status = UserStatus.DELETED_PENDING
    await session.commit()
    assert await store.resolve(session, hash_token(tokens["live"])) is None
