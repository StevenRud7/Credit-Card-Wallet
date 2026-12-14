from __future__ import annotations

from datetime import date
from uuid import UUID

from pydantic import BaseModel, Field


class PoolingNoteOut(BaseModel):
    user_card_id: UUID
    card_name: str
    partner_member_id: UUID
    partner_card_name: str
    program: str
    shared: bool = Field(description="True: the points pool across members.")
    text: str


class HouseholdMemberOut(BaseModel):
    id: UUID
    name: str
    is_primary: bool
    open_cards: int
    total_cards: int
    new_cards_24: int = Field(description="Personal cards opened in the last 24 months.")
    next_drop_on: date | None = Field(description="When the oldest of those stops counting.")
    pooling: list[PoolingNoteOut]


class HouseholdResponse(BaseModel):
    members: list[HouseholdMemberOut]


class HouseholdMemberIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class HouseholdMemberUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
