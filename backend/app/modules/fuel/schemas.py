from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

Litres = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]
PositiveLitres = Annotated[Decimal, Field(gt=0, max_digits=20, decimal_places=6)]
SignedLitres = Annotated[Decimal, Field(max_digits=20, decimal_places=6)]
Code = Annotated[str, Field(min_length=1, max_length=100, pattern=r".*\S.*")]
Reason = Annotated[str, Field(min_length=1, pattern=r".*\S.*")]


class FuelSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class FuelTypeCreate(FuelSchema):
    code: Annotated[str, Field(min_length=1, max_length=50, pattern=r".*\S.*")]
    name: Annotated[str, Field(min_length=1, max_length=100, pattern=r".*\S.*")]


class FuelStorageUnitCreate(FuelSchema):
    code: Code
    fuel_type_id: UUID
    location: Annotated[str, Field(min_length=1, max_length=250)]
    capacity_litres: PositiveLitres | None = None
    capacity_verified_at: AwareDatetime | None = None
    capacity_verified_by_id: UUID | None = None
    low_stock_threshold_litres: Litres | None = None

    @model_validator(mode="after")
    def validate_capacity(self) -> FuelStorageUnitCreate:
        values = (self.capacity_litres, self.capacity_verified_at, self.capacity_verified_by_id)
        if any(value is not None for value in values) and not all(
            value is not None for value in values
        ):
            raise ValueError("Capacity requires a verification timestamp and verifier.")
        return self


class FuelPumpCreate(FuelSchema):
    code: Code
    meter_type: Literal["unknown", "cumulative", "resettable"] = "unknown"
    notes: str | None = None


class FuelPumpAssignmentCreate(FuelSchema):
    pump_id: UUID
    storage_unit_id: UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_interval(self) -> FuelPumpAssignmentCreate:
        if self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("Assignment end must be after its start.")
        return self


class FuelAssetCreate(FuelSchema):
    code: Code
    name: Annotated[str, Field(min_length=1, max_length=200)]
    asset_type: Literal["vehicle", "boat"]
    department_id: UUID | None = None


class FuelReceiptCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    supplier_id: UUID | None = None
    purchase_order_id: UUID | None = None
    goods_received_note_id: UUID | None = None
    received_at: AwareDatetime
    notes: str | None = None


class FuelReceiptLineCreate(FuelSchema):
    storage_unit_id: UUID
    line_number: Annotated[int, Field(gt=0)]
    litres: PositiveLitres


class FuelRequestCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    department_id: UUID
    asset_id: UUID
    fuel_type_id: UUID
    litres_requested: PositiveLitres
    destination: Annotated[str, Field(min_length=1, max_length=250)]
    purpose: Reason
    required_date: date


class FuelIssueCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    request_id: UUID
    odometer: Litres | None = None
    engine_hours: Litres | None = None


class FuelIssueLineCreate(FuelSchema):
    storage_unit_id: UUID
    pump_assignment_id: UUID | None = None
    line_number: Annotated[int, Field(gt=0)]
    litres: PositiveLitres
    measurement_method: Literal["meter", "manual"]
    manual_reason: str | None = None

    @model_validator(mode="after")
    def validate_measurement(self) -> FuelIssueLineCreate:
        if self.measurement_method == "manual" and not (self.manual_reason or "").strip():
            raise ValueError("Manual measurements require a reason.")
        if self.measurement_method == "meter" and self.pump_assignment_id is None:
            raise ValueError("Meter measurements require a pump assignment.")
        return self


class FuelMeterReadingCreate(FuelSchema):
    pump_assignment_id: UUID
    issue_line_id: UUID | None = None
    reading_type: Literal["opening", "closing", "reset"]
    reading: Litres
    read_at: AwareDatetime
    reason: str | None = None

    @model_validator(mode="after")
    def validate_reset(self) -> FuelMeterReadingCreate:
        if self.reading_type == "reset" and not (self.reason or "").strip():
            raise ValueError("Meter resets require a reason.")
        return self


class FuelReconciliationCreate(FuelSchema):
    reference: Code
    storage_unit_id: UUID
    measured_litres: Litres
    counted_at: AwareDatetime
    notes: str | None = None


class FuelAdjustmentCreate(FuelSchema):
    reference: Code
    storage_unit_id: UUID
    reconciliation_id: UUID | None = None
    litres_delta: SignedLitres
    reason: Reason

    @model_validator(mode="after")
    def validate_delta(self) -> FuelAdjustmentCreate:
        if self.litres_delta == 0:
            raise ValueError("Adjustment must be nonzero.")
        return self


class FuelReversalCreate(FuelSchema):
    original_movement_id: UUID
    reason: Reason


class FuelStockMovementResponse(FuelSchema):
    id: UUID
    storage_unit_id: UUID
    receipt_line_id: UUID | None
    issue_line_id: UUID | None
    adjustment_id: UUID | None
    reversal_id: UUID | None
    litres_delta: Decimal
    occurred_at: datetime
    created_by_id: UUID
    created_at: datetime


class FuelTypeResponse(FuelTypeCreate):
    id: UUID
    is_active: bool


class FuelStorageUnitResponse(FuelStorageUnitCreate):
    id: UUID
    is_active: bool


class FuelPumpResponse(FuelPumpCreate):
    id: UUID
    is_active: bool


class FuelPumpAssignmentResponse(FuelPumpAssignmentCreate):
    id: UUID


class FuelAssetResponse(FuelAssetCreate):
    id: UUID
    is_active: bool


class FuelReceiptResponse(FuelReceiptCreate):
    id: UUID
    received_by_id: UUID
    status: Literal["draft", "posted", "cancelled"]
    posted_at: datetime | None


class FuelReceiptLineResponse(FuelReceiptLineCreate):
    id: UUID
    receipt_id: UUID


class FuelRequestResponse(FuelRequestCreate):
    id: UUID
    requested_by_id: UUID
    status: Literal["draft", "submitted", "approved", "rejected", "cancelled"]
    decided_by_id: UUID | None
    decided_at: datetime | None
    decision_notes: str | None


class FuelIssueResponse(FuelIssueCreate):
    id: UUID
    issued_by_id: UUID | None
    issued_at: datetime | None
    status: Literal["draft", "posted", "cancelled"]
    posted_at: datetime | None


class FuelIssueLineResponse(FuelIssueLineCreate):
    id: UUID
    issue_id: UUID
    recorded_by_id: UUID


class FuelMeterReadingResponse(FuelMeterReadingCreate):
    id: UUID
    recorded_by_id: UUID


class FuelReconciliationResponse(FuelReconciliationCreate):
    id: UUID
    book_litres: Decimal
    counted_by_id: UUID


class FuelAdjustmentResponse(FuelAdjustmentCreate):
    id: UUID
    status: Literal["draft", "submitted", "approved", "rejected", "posted"]
    approved_by_id: UUID | None
    approved_at: datetime | None
    posted_at: datetime | None


class FuelReversalResponse(FuelReversalCreate):
    id: UUID
    status: Literal["draft", "submitted", "approved", "rejected", "posted"]
    approved_by_id: UUID | None
    approved_at: datetime | None
    posted_at: datetime | None
