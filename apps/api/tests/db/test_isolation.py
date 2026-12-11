"""User data isolation on the real schema.

- Repositories: another user's rows are invisible ("not found" -> 404).
- Database: composite same-user FKs reject cross-user references even if code is buggy.
- Cascades: deleting a user removes their data; deleting a card keeps its transactions.
"""

from __future__ import annotations

import pytest
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db.user_scope_guard import SKIP_USER_SCOPE_CHECK, MissingUserScopeError
from app.models import Transaction, User, UserCard
from app.models.enums import CategorySource, TransactionSource
from app.repositories.wallet import TransactionRepository, UserCardRepository
from tests.db.conftest import TODAY, make_catalog, make_user

pytestmark = pytest.mark.db


async def test_users_cannot_see_each_others_cards_or_transactions(session: AsyncSession) -> None:
    catalog = await make_catalog(session)
    alice, alice_member = await make_user(session, "alice")
    bob, _ = await make_user(session, "bob")

    alice_cards = UserCardRepository(session, alice)
    card = await alice_cards.add(
        UserCard(member_id=alice_member, card_id=catalog.card.id, opened_on=TODAY)
    )
    tx = await TransactionRepository(session, alice).add(
        Transaction(
            member_id=alice_member,
            user_card_id=card.id,
            occurred_on=TODAY,
            amount_cents=12_34,
            merchant_text="Cafe",
            category_id=catalog.category.id,
            category_source=CategorySource.USER,
            source=TransactionSource.MANUAL,
        )
    )
    await session.commit()

    bob_cards, bob_txs = UserCardRepository(session, bob), TransactionRepository(session, bob)
    assert await bob_cards.get(card.id) is None
    assert await bob_txs.get(tx.id) is None
    assert await bob_cards.list() == []
    assert await bob_txs.list() == []
    assert await bob_txs.delete(tx.id) is False
    assert await alice_cards.get(card.id) is not None


async def test_unscoped_query_is_blocked(session: AsyncSession) -> None:
    with pytest.raises(MissingUserScopeError):
        await session.execute(select(Transaction))


async def test_db_rejects_cross_user_card_reference(
    sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    async with sessionmaker() as session:
        catalog = await make_catalog(session)
        alice, alice_member = await make_user(session, "alice")
        bob, bob_member = await make_user(session, "bob")
        bobs_card = await UserCardRepository(session, bob).add(
            UserCard(member_id=bob_member, card_id=catalog.card.id, opened_on=TODAY)
        )
        await session.commit()
        ids = (catalog.category.id, alice, alice_member, bobs_card.id)

    category_id, alice, alice_member, bobs_card_id = ids
    async with sessionmaker() as session:
        # A buggy caller tries to log Alice's spend on Bob's card.
        session.add(
            Transaction(
                user_id=alice,
                member_id=alice_member,
                user_card_id=bobs_card_id,
                occurred_on=TODAY,
                amount_cents=500,
                merchant_text="X",
                category_id=category_id,
                category_source=CategorySource.USER,
                source=TransactionSource.MANUAL,
            )
        )
        with pytest.raises(IntegrityError, match="same_user"):
            await session.commit()


async def test_db_rejects_cross_user_member(session: AsyncSession) -> None:
    catalog = await make_catalog(session)
    alice, _ = await make_user(session, "alice")
    _, bob_member = await make_user(session, "bob")
    session.add(
        UserCard(user_id=alice, member_id=bob_member, card_id=catalog.card.id, opened_on=TODAY)
    )
    with pytest.raises(IntegrityError, match="same_user"):
        await session.flush()


async def test_deleting_card_keeps_transactions_and_deleting_user_cascades(
    session: AsyncSession,
) -> None:
    catalog = await make_catalog(session)
    alice, member = await make_user(session, "alice")
    card = await UserCardRepository(session, alice).add(
        UserCard(member_id=member, card_id=catalog.card.id, opened_on=TODAY)
    )
    txs = TransactionRepository(session, alice)
    tx = await txs.add(
        Transaction(
            member_id=member,
            user_card_id=card.id,
            occurred_on=TODAY,
            amount_cents=-250,  # refund
            merchant_text="Store",
            category_id=catalog.category.id,
            category_source=CategorySource.MERCHANT,
            source=TransactionSource.MANUAL,
        )
    )
    await session.commit()
    card_id, tx_id = card.id, tx.id

    assert await UserCardRepository(session, alice).delete(card_id) is True
    await session.commit()
    session.expire_all()
    reloaded = await txs.get(tx_id)
    assert reloaded is not None
    assert reloaded.user_card_id is None  # becomes "unknown card"

    await session.execute(delete(User).where(User.id == alice))
    await session.commit()
    remaining = await session.execute(
        select(Transaction), execution_options={SKIP_USER_SCOPE_CHECK: True}
    )
    assert remaining.all() == []
