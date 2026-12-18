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
    serial_number: Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None = (
        None
    )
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
    name: Annotated[str, Field(min_length=1, max_length=200, pattern=r".*\S.*")]
    asset_type: Literal["vehicle", "boat"]
    department_id: UUID
    registration_number: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None
    boat_identifier: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None
    engine_identifier: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None

    @model_validator(mode="after")
    def validate_category_details(self) -> FuelAssetCreate:
        if self.asset_type == "vehicle":
            if self.registration_number is None or self.boat_identifier or self.engine_identifier:
                raise ValueError("Vehicles require a registration number and no boat identifiers.")
        elif self.boat_identifier is None or self.registration_number:
            raise ValueError("Boats require a boat identifier and no vehicle registration.")
        return self


class FuelAssetUpdate(FuelSchema):
    name: Annotated[str, Field(min_length=1, max_length=200, pattern=r".*\S.*")] | None = None
    department_id: UUID | None = None
    registration_number: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None
    boat_identifier: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None
    engine_identifier: (
        Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None
    ) = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def validate_required_fields(self) -> FuelAssetUpdate:
        for field in ("name", "department_id", "is_active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null.")
        return self


class FuelConsumptionCreate(FuelSchema):
    client_transaction_id: UUID | None = None
    fuel_type_id: UUID
    period_start: AwareDatetime
    period_end: AwareDatetime
    start_reading: Litres
    end_reading: Litres
    litres_consumed: Litres
    evidence_reference: Annotated[str, Field(min_length=1, max_length=1000, pattern=r".*\S.*")]

    @model_validator(mode="after")
    def validate_interval(self) -> FuelConsumptionCreate:
        if self.period_end <= self.period_start:
            raise ValueError("The measurement period must end after it starts.")
        if self.end_reading <= self.start_reading:
            raise ValueError("The ending reading must exceed the starting reading.")
        return self


class FuelReceiptLineCreate(FuelSchema):
    storage_unit_id: UUID
    line_number: Annotated[int, Field(gt=0)]
    litres: PositiveLitres


class FuelReceiptAllocation(FuelSchema):
    storage_unit_id: UUID
    litres: PositiveLitres


class FuelReceiptCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    supplier_id: UUID
    delivery_reference: Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")]
    fuel_type_id: UUID
    litres_received: PositiveLitres
    received_at: AwareDatetime
    notes: str | None = None
    lines: Annotated[list[FuelReceiptAllocation], Field(min_length=1)]

    @model_validator(mode="after")
    def validate_allocations(self) -> FuelReceiptCreate:
        if sum((line.litres for line in self.lines), Decimal("0")) != self.litres_received:
            raise ValueError("Allocated litres must equal the delivery quantity.")
        if len({line.storage_unit_id for line in self.lines}) != len(self.lines):
            raise ValueError("Each drum may appear only once per receipt.")
        return self


class FuelRequestCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    department_id: UUID
    asset_id: UUID
    fuel_type_id: UUID
    litres_requested: PositiveLitres
    destination: Annotated[str, Field(min_length=1, max_length=250, pattern=r".*\S.*")]
    purpose: Reason
    required_date: date


class FuelIssueCreate(FuelSchema):
    reference: Code
    client_transaction_id: UUID | None = None
    request_id: UUID
    driver_or_operator: Annotated[str, Field(min_length=1, max_length=200, pattern=r".*\S.*")]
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
    expected_ledger_entries: Annotated[int, Field(ge=0)]


class FuelReconciliationResponse(FuelSchema):
    id: UUID
    reference: str
    storage_unit_id: UUID
    measured_litres: Decimal
    book_litres: Decimal
    variance_litres: Decimal
    ledger_entries_count: int | None
    counted_at: datetime
    counted_by_id: UUID
    notes: str | None
    submitted_for_investigation: bool


class FuelTypeThresholdUpdate(FuelSchema):
    low_stock_threshold_litres: Litres | None


class FuelAdjustmentCreate(FuelSchema):
    reference: Code
    storage_unit_id: UUID
    reconciliation_id: UUID | None = None
    adjustment_type: Literal["opening", "adjustment", "loss", "spillage"] = "adjustment"
    litres_delta: SignedLitres
    reason: Reason

    @model_validator(mode="after")
    def validate_delta(self) -> FuelAdjustmentCreate:
        if self.litres_delta == 0:
            raise ValueError("Adjustment must be nonzero.")
        if self.adjustment_type == "opening" and self.litres_delta < 0:
            raise ValueError("An opening balance must be positive.")
        if self.adjustment_type in {"loss", "spillage"} and self.litres_delta > 0:
            raise ValueError("Loss and spillage quantities must be negative.")
        return self


class FuelReversalCreate(FuelSchema):
    original_movement_id: UUID
    reason: Reason


class FuelStockMovementResponse(FuelSchema):
    id: UUID
    storage_unit_id: UUID
    fuel_type_id: UUID
    transaction_reference: str
    related_transaction_reference: str
    movement_type: Literal[
        "opening", "receipt", "issue", "adjustment", "loss", "spillage", "reversal"
    ]
    previous_balance: Decimal
    new_balance: Decimal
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
    low_stock_threshold_litres: Decimal | None


class FuelStorageUnitResponse(FuelSchema):
    id: UUID
    code: str
    fuel_type_id: UUID
    location: str
    capacity_litres: Decimal | None
    capacity_verified_at: datetime | None
    capacity_verified_by_id: UUID | None
    low_stock_threshold_litres: Decimal | None
    is_active: bool
    balance_litres: Decimal
    ledger_entries_count: int
    effective_low_stock_threshold_litres: Decimal | None
    is_low_stock: bool


class FuelPumpResponse(FuelPumpCreate):
    id: UUID
    is_active: bool
    meter_version: int


class FuelPumpAssignmentResponse(FuelSchema):
    id: UUID
    pump_id: UUID
    storage_unit_id: UUID
    starts_at: datetime
    ends_at: datetime | None


class FuelAssetResponse(FuelSchema):
    id: UUID
    code: str
    name: str
    asset_type: Literal["vehicle", "boat"]
    department_id: UUID | None
    registration_number: str | None
    boat_identifier: str | None
    engine_identifier: str | None
    is_active: bool


class FuelConsumptionResponse(FuelConsumptionCreate):
    id: UUID
    asset_id: UUID
    period_start: datetime
    period_end: datetime
    reading_type: Literal["odometer", "engine_hours"]
    recorded_by_id: UUID
    created_at: datetime
    consumption_rate: Decimal
    rate_unit: Literal["litres_per_100_km", "litres_per_engine_hour"]


class FuelAssetIssueHistory(FuelSchema):
    issue_id: UUID
    issue_reference: str
    request_reference: str
    fuel_type_id: UUID
    department_id: UUID
    driver_or_operator: str | None
    destination: str
    purpose: str
    issued_at: datetime
    issued_by_id: UUID
    authorised_by_id: UUID
    odometer: Decimal | None
    engine_hours: Decimal | None
    litres_issued: Decimal
    litres_reversed: Decimal
    net_litres_issued: Decimal


class FuelReceiptResponse(FuelSchema):
    id: UUID
    reference: str
    client_transaction_id: UUID | None
    supplier_id: UUID | None
    delivery_reference: str | None
    fuel_type_id: UUID | None
    litres_received: Decimal | None
    received_at: datetime
    notes: str | None
    received_by_id: UUID
    status: Literal["draft", "posted", "cancelled"]
    posted_at: datetime | None
    lines: list[FuelReceiptLineResponse]


class FuelReceiptLineResponse(FuelReceiptLineCreate):
    id: UUID
    receipt_id: UUID


class FuelRequestResponse(FuelRequestCreate):
    id: UUID
    requested_by_id: UUID
    submitted_at: datetime | None
    status: Literal["draft", "submitted", "approved", "rejected", "cancelled"]
    decided_by_id: UUID | None
    decided_at: datetime | None
    decision_notes: str | None


class FuelIssueResponse(FuelIssueCreate):
    id: UUID
    driver_or_operator: str | None
    issued_by_id: UUID | None
    issued_at: datetime | None
    status: Literal["draft", "posted", "cancelled"]
    posted_at: datetime | None


class FuelIssueLineResponse(FuelIssueLineCreate):
    id: UUID
    issue_id: UUID
    recorded_by_id: UUID
    meter_type_snapshot: Literal["unknown", "cumulative", "resettable"] | None
    meter_version_snapshot: int | None


class FuelMeterReadingResponse(FuelSchema):
    id: UUID
    pump_assignment_id: UUID
    issue_line_id: UUID | None
    reading_type: Literal["opening", "closing", "reset"]
    reading: Decimal
    read_at: datetime
    reason: str | None
    recorded_by_id: UUID
    meter_type_snapshot: Literal["unknown", "cumulative", "resettable"]
    meter_version: int
    delta_litres: Decimal | None


class FuelIssueLineDetail(FuelIssueLineResponse):
    pump_id: UUID | None
    readings: list[FuelMeterReadingResponse]


class FuelIssueDetail(FuelIssueResponse):
    request: FuelRequestResponse
    lines: list[FuelIssueLineDetail]


class FuelIssueCancellation(FuelSchema):
    reason: Reason


class FuelStorageRegister(FuelSchema):
    code: Code
    fuel_type_id: UUID
    location: Annotated[str, Field(min_length=1, max_length=250, pattern=r".*\S.*")]
    capacity_litres: PositiveLitres | None = None
    low_stock_threshold_litres: Litres | None = None


class FuelStorageUpdate(FuelSchema):
    location: Annotated[str, Field(min_length=1, max_length=250, pattern=r".*\S.*")] | None = None
    capacity_litres: PositiveLitres | None = None
    low_stock_threshold_litres: Litres | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def reject_null_required_fields(self) -> FuelStorageUpdate:
        for field in ("location", "is_active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null.")
        return self


class FuelPumpUpdate(FuelSchema):
    serial_number: Annotated[str, Field(min_length=1, max_length=150, pattern=r".*\S.*")] | None = (
        None
    )
    meter_type: Literal["unknown", "cumulative", "resettable"] | None = None
    meter_change_reason: str | None = None
    is_active: bool | None = None
    notes: str | None = None

    @model_validator(mode="after")
    def reject_null_required_fields(self) -> FuelPumpUpdate:
        for field in ("meter_type", "is_active"):
            if field in self.model_fields_set and getattr(self, field) is None:
                raise ValueError(f"{field} cannot be null.")
        return self


class FuelAssignmentCreate(FuelSchema):
    storage_unit_id: UUID
    starts_at: AwareDatetime
    ends_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_interval(self) -> FuelAssignmentCreate:
        if self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("Assignment end must be after its start.")
        return self


class FuelAssignmentClose(FuelSchema):
    ends_at: AwareDatetime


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


class FuelDecision(FuelSchema):
    decision: Literal["approved", "rejected"]
    comments: str | None = None

    @model_validator(mode="after")
    def require_rejection_reason(self) -> FuelDecision:
        if self.decision == "rejected" and not (self.comments or "").strip():
            raise ValueError("A rejection reason is required.")
        return self
