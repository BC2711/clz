from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

PositiveOrZeroQuantity = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]


class StocktakeCreate(BaseModel):
    store_id: UUID
    category_ids: list[UUID] = Field(min_length=1, max_length=200)
    counter_ids: list[UUID] = Field(min_length=1, max_length=200)
    notes: str | None = None


class StocktakeResponse(BaseModel):
    id: UUID
    reference: str
    store_id: UUID
    status: str
    category_ids: list[UUID]
    counter_ids: list[UUID]
    started_at: datetime | None
    completed_at: datetime | None
    notes: str | None
    created_by_id: UUID | None
    created_at: datetime


class StocktakePage(BaseModel):
    items: list[StocktakeResponse]
    offset: int
    limit: int
    total: int


class StocktakeCountAssignment(BaseModel):
    count_id: UUID
    counter_id: UUID


class StocktakeAssignments(BaseModel):
    assignments: list[StocktakeCountAssignment] = Field(min_length=1, max_length=1000)


class PhysicalCountInput(BaseModel):
    physical_quantity: PositiveOrZeroQuantity
    remarks: str | None = None


class VerificationCountInput(BaseModel):
    physical_quantity: PositiveOrZeroQuantity
    remarks: str | None = None


class StocktakeBlindCount(BaseModel):
    count_id: UUID
    item_id: UUID
    part_number: str
    description: str
    category_id: UUID | None
    category: str | None
    bin_location_id: UUID | None
    bin_location: str | None
    physical_quantity: Decimal | None
    counter_id: UUID | None
    counter: str | None
    count_date: datetime | None
    remarks: str | None


class StocktakeVerificationCount(BaseModel):
    count_id: UUID
    item_id: UUID
    part_number: str
    description: str
    category_id: UUID | None
    category: str | None
    bin_location_id: UUID | None
    bin_location: str | None
    system_quantity: Decimal
    first_count_quantity: Decimal
    physical_quantity: Decimal | None
    variance: Decimal | None
    verified_by_id: UUID | None
    verified_at: datetime | None
    remarks: str | None


class StocktakeCountPage(BaseModel):
    items: list[StocktakeBlindCount]
    offset: int
    limit: int
    total: int


class StocktakeVerificationPage(BaseModel):
    items: list[StocktakeVerificationCount]
    offset: int
    limit: int
    total: int


class StocktakeHistoryEntry(BaseModel):
    id: UUID
    action: str
    actor_id: UUID | None
    created_at: datetime
    before_data: dict[str, object] | None
    after_data: dict[str, object] | None


class StockAdjustmentCreate(BaseModel):
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None = None
    proposed_balance: PositiveOrZeroQuantity
    reason: str = Field(min_length=1, max_length=2000)
    notes: str | None = None
    supporting_document: str | None = Field(default=None, max_length=2000)

    @field_validator("reason")
    @classmethod
    def reject_blank_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("An adjustment reason must not be blank.")
        return value.strip()


class StockAdjustmentDecision(BaseModel):
    comments: str | None = Field(default=None, max_length=2000)


class StockAdjustmentResponse(BaseModel):
    id: UUID
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    previous_balance: Decimal | None
    proposed_balance: Decimal | None
    quantity_delta: Decimal
    reason: str
    status: str
    prepared_by_id: UUID
    approved_by_id: UUID | None
    approved_at: datetime | None
    approval_comments: str | None
    posted_at: datetime | None
    notes: str | None
    supporting_document: str | None
    created_at: datetime


class StockAdjustmentPage(BaseModel):
    items: list[StockAdjustmentResponse]
    offset: int
    limit: int
    total: int
