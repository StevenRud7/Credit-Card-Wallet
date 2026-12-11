"""User-scoped repositories for wallet and spending data (full CRUD lands in Phase 1)."""

from __future__ import annotations

from app.models import HouseholdMember, Transaction, UserCard
from app.repositories.base import UserOwnedRepository


class HouseholdMemberRepository(UserOwnedRepository[HouseholdMember]):
    model = HouseholdMember


class UserCardRepository(UserOwnedRepository[UserCard]):
    model = UserCard


class TransactionRepository(UserOwnedRepository[Transaction]):
    model = Transaction
