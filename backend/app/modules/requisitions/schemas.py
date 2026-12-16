from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

Quantity = Annotated[Decimal, Field(gt=0, max_digits=20, decimal_places=6)]


class RequisitionItemInput(BaseModel):
    item_id: UUID
    quantity_requested: Quantity
    notes: str | None = None


class RequisitionCreate(BaseModel):
    department_id: UUID
    items: list[RequisitionItemInput] = Field(min_length=1, max_length=500)
    notes: str | None = None


class RequisitionItemsCreate(BaseModel):
    items: list[RequisitionItemInput] = Field(min_length=1, max_length=500)


class ApprovalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    approver_id: UUID
    approver_username: str
    approver_display_name: str
    decision: str
    decided_at: datetime
    comments: str | None


class RequisitionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    reference: str
    requested_by_id: UUID
    requested_by_display_name: str
    department_id: UUID
    department_name: str
    status: str
    requested_at: datetime
    notes: str | None
    rejection_reason: str | None
    latest_approval: ApprovalResponse | None = None
    items: list[RequisitionItemResponse]


class RequisitionItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    line_number: int
    item_id: UUID
    item_part_number: str
    item_name: str
    unit_name: str
    quantity_requested: Decimal
    quantity_issued: Decimal
    notes: str | None


class RequisitionPage(BaseModel):
    items: list[RequisitionResponse]
    offset: int
    limit: int
    total: int


class ApprovalDecision(BaseModel):
    comments: str | None = Field(default=None, max_length=2000)


class RejectionDecision(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)

    @field_validator("reason")
    @classmethod
    def reject_blank_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A rejection reason must not be blank.")
        return value.strip()


class RequisitionHistoryEntry(BaseModel):
    id: UUID
    action: str
    actor_id: UUID | None
    created_at: datetime
    before_data: dict[str, object] | None
    after_data: dict[str, object] | None


class GoodsReceivedItemInput(BaseModel):
    purchase_order_item_id: UUID
    quantity_received: Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]
    quantity_damaged: Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]
    quantity_missing: Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]
    bin_location_id: UUID | None = None
    description: str | None = Field(default=None, max_length=500)
    remarks: str | None = None


class GoodsReceivedNoteCreate(BaseModel):
    supplier_id: UUID
    purchase_order_id: UUID
    receiving_store_id: UUID
    delivery_reference: str | None = Field(default=None, max_length=150)
    received_at: AwareDatetime | None = None
    items: list[GoodsReceivedItemInput] = Field(min_length=1, max_length=500)
    remarks: str | None = None


class GoodsReceivedItemResponse(BaseModel):
    id: UUID
    line_number: int
    item_id: UUID
    part_number: str
    description: str
    purchase_order_item_id: UUID | None
    quantity_ordered: Decimal | None
    quantity_received: Decimal
    quantity_damaged: Decimal
    quantity_accepted: Decimal
    quantity_missing: Decimal
    bin_location_id: UUID | None
    remarks: str | None


class GoodsReceivedNoteResponse(BaseModel):
    id: UUID
    reference: str
    supplier_id: UUID
    supplier_name: str
    purchase_order_id: UUID | None
    purchase_order_number: str | None
    receiving_store_id: UUID
    received_by_id: UUID
    received_by_display_name: str
    received_at: datetime
    delivery_reference: str | None
    status: str
    posted_at: datetime | None
    remarks: str | None
    items: list[GoodsReceivedItemResponse]


class GoodsReceivedNotePage(BaseModel):
    items: list[GoodsReceivedNoteResponse]
    offset: int
    limit: int
    total: int


class StockIssueItemInput(BaseModel):
    requisition_item_id: UUID
    quantity_issued: Quantity
    store_id: UUID
    bin_location_id: UUID | None = None
    remarks: str | None = None


class StockIssueCreate(BaseModel):
    requisition_id: UUID
    items: list[StockIssueItemInput] = Field(min_length=1, max_length=500)
    remarks: str | None = None


class StockIssueItemResponse(BaseModel):
    id: UUID
    line_number: int
    requisition_item_id: UUID
    item_id: UUID
    quantity_issued: Decimal
    store_id: UUID
    bin_location_id: UUID | None
    remarks: str | None


class StockIssueResponse(BaseModel):
    id: UUID
    reference: str
    requisition_id: UUID
    department_id: UUID
    issued_by_id: UUID
    issued_by_display_name: str
    status: str
    issued_at: datetime
    posted_at: datetime | None
    remarks: str | None
    items: list[StockIssueItemResponse]


class StockIssuePage(BaseModel):
    items: list[StockIssueResponse]
    offset: int
    limit: int
    total: int


class AvailableStockResponse(BaseModel):
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    quantity_available: Decimal
