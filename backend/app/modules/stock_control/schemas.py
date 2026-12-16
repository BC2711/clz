from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

PositiveOrZeroQuantity = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]
PositiveQuantity = Annotated[Decimal, Field(gt=0, max_digits=20, decimal_places=6)]
QuarantineReasonType = Literal["expired", "damaged", "obsolete", "unwanted", "other"]


class StocktakeCreate(BaseModel):
    store_id: UUID
    category_ids: list[UUID] = Field(min_length=1, max_length=200)
    counter_ids: list[UUID] = Field(min_length=1, max_length=200)
    notes: str | None = None


class StocktakeResponse(BaseModel):
    id: UUID
    reference: str
    store_id: UUID
    store_name: str
    status: str
    category_ids: list[UUID]
    category_names: list[str]
    counter_ids: list[UUID]
    counter_names: list[str]
    started_at: datetime | None
    completed_at: datetime | None
    notes: str | None
    created_by_id: UUID | None
    created_by_display_name: str | None
    created_at: datetime
    count_total: int
    first_counted_total: int
    verification_counted_total: int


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
    verified_by_display_name: str | None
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
    actor_display_name: str | None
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
    reference: str
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    previous_balance: Decimal | None
    proposed_balance: Decimal | None
    quantity_delta: Decimal
    reason: str
    status: str
    prepared_by_id: UUID
    prepared_by_display_name: str
    approved_by_id: UUID | None
    approved_by_display_name: str | None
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


class StockOperationHistoryEntry(BaseModel):
    id: UUID
    action: str
    actor_id: UUID | None
    created_at: datetime
    before_data: dict[str, object] | None
    after_data: dict[str, object] | None


class StockReturnItemInput(BaseModel):
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None = None
    stock_issue_item_id: UUID | None = None
    quantity_returned: PositiveQuantity
    condition: str = Field(min_length=1, max_length=500)

    @field_validator("condition")
    @classmethod
    def reject_blank_condition(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A return condition must not be blank.")
        return value.strip()


class StockReturnCreate(BaseModel):
    department_id: UUID
    returned_at: AwareDatetime | None = None
    remarks: str | None = Field(default=None, max_length=2000)
    items: list[StockReturnItemInput] = Field(min_length=1, max_length=200)


class StockReturnAcceptedItem(BaseModel):
    stock_return_item_id: UUID
    quantity_accepted: PositiveOrZeroQuantity


class StockReturnConfirmation(BaseModel):
    items: list[StockReturnAcceptedItem] = Field(min_length=1, max_length=200)


class StockReturnItemResponse(BaseModel):
    id: UUID
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    stock_issue_item_id: UUID | None
    quantity_returned: Decimal
    quantity_accepted: Decimal
    condition: str | None


class StockReturnResponse(BaseModel):
    id: UUID
    reference: str
    department_id: UUID
    stock_issue_id: UUID | None
    returned_by_id: UUID
    returned_at: datetime
    status: str
    posted_at: datetime | None
    remarks: str | None
    items: list[StockReturnItemResponse]


class StockReturnPage(BaseModel):
    items: list[StockReturnResponse]
    offset: int
    limit: int
    total: int


class StockTransferItemInput(BaseModel):
    item_id: UUID
    from_store_id: UUID
    from_bin_location_id: UUID | None = None
    to_store_id: UUID
    to_bin_location_id: UUID | None = None
    quantity_transferred: PositiveQuantity


class StockTransferCreate(BaseModel):
    remarks: str | None = Field(default=None, max_length=2000)
    items: list[StockTransferItemInput] = Field(min_length=1, max_length=200)


class StockTransferItemResponse(BaseModel):
    id: UUID
    item_id: UUID
    from_store_id: UUID
    from_bin_location_id: UUID | None
    to_store_id: UUID
    to_bin_location_id: UUID | None
    quantity_transferred: Decimal


class StockTransferResponse(BaseModel):
    id: UUID
    reference: str
    requested_by_id: UUID
    transfer_date: datetime
    status: str
    posted_at: datetime | None
    remarks: str | None
    items: list[StockTransferItemResponse]


class StockTransferPage(BaseModel):
    items: list[StockTransferResponse]
    offset: int
    limit: int
    total: int


class QuarantineCreate(BaseModel):
    item_id: UUID
    source_store_id: UUID
    source_bin_location_id: UUID | None = None
    quarantine_store_id: UUID
    quarantine_bin_location_id: UUID
    quantity_quarantined: PositiveQuantity
    reason_type: QuarantineReasonType
    reason: str = Field(min_length=1, max_length=2000)
    condition: str | None = Field(default=None, max_length=1000)

    @field_validator("reason")
    @classmethod
    def reject_blank_quarantine_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A quarantine reason must not be blank.")
        return value.strip()


class QuarantineInspection(BaseModel):
    findings: str = Field(min_length=1, max_length=4000)
    recommendation: str = Field(min_length=1, max_length=2000)

    @field_validator("findings", "recommendation")
    @classmethod
    def reject_blank_inspection_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Inspection findings and recommendation must not be blank.")
        return value.strip()


class QuarantineResponse(BaseModel):
    id: UUID
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    source_store_id: UUID | None
    source_bin_location_id: UUID | None
    stock_transfer_id: UUID | None
    quantity_quarantined: Decimal
    quantity_disposed: Decimal
    reason_type: QuarantineReasonType
    reason: str
    condition: str | None
    status: str
    recorded_at: datetime
    recorded_by_id: UUID | None
    inspected_by_id: UUID | None
    inspected_at: datetime | None
    inspection_findings: str | None
    recommendation: str | None


class QuarantinePage(BaseModel):
    items: list[QuarantineResponse]
    offset: int
    limit: int
    total: int


class DisposalItemInput(BaseModel):
    quarantine_record_id: UUID
    quantity_to_dispose: PositiveQuantity
    notes: str | None = Field(default=None, max_length=2000)


class DisposalRequestCreate(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)
    items: list[DisposalItemInput] = Field(min_length=1, max_length=200)

    @field_validator("reason")
    @classmethod
    def reject_blank_disposal_reason(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A disposal reason must not be blank.")
        return value.strip()

    @model_validator(mode="after")
    def reject_duplicate_quarantine_records(self) -> DisposalRequestCreate:
        ids = [line.quarantine_record_id for line in self.items]
        if len(set(ids)) != len(ids):
            raise ValueError("A quarantine record may appear only once per disposal request.")
        return self


class DisposalDecision(BaseModel):
    decision: Literal["Approved", "Rejected"]
    comments: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def require_rejection_reason(self) -> DisposalDecision:
        if self.decision == "Rejected" and not (self.comments and self.comments.strip()):
            raise ValueError("A rejection decision requires a reason in comments.")
        if self.comments is not None:
            self.comments = self.comments.strip()
        return self


class DisposalItemResponse(BaseModel):
    id: UUID
    quarantine_record_id: UUID | None
    item_id: UUID
    store_id: UUID
    bin_location_id: UUID | None
    quantity_to_dispose: Decimal
    notes: str | None


class DisposalApprovalResponse(BaseModel):
    id: UUID
    approver_id: UUID
    decision: str
    decided_at: datetime
    comments: str | None


class DisposalRequestResponse(BaseModel):
    id: UUID
    reference: str
    requested_by_id: UUID
    status: str
    reason: str
    requested_at: datetime
    posted_at: datetime | None
    disposed_by_id: UUID | None
    approved_by_id: UUID | None
    approved_at: datetime | None
    items: list[DisposalItemResponse]
    approvals: list[DisposalApprovalResponse]


class DisposalRequestPage(BaseModel):
    items: list[DisposalRequestResponse]
    offset: int
    limit: int
    total: int
