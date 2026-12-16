from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

Quantity = Annotated[Decimal, Field(gt=0, max_digits=20, decimal_places=6)]
NonNegativeAmount = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]


class SupplierCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=250)
    contact_name: str | None = Field(default=None, max_length=200)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    address: str | None = None

    @field_validator("code", "name")
    @classmethod
    def reject_blank_required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This value must not be blank.")
        return value.strip()


class SupplierUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=250)
    contact_name: str | None = Field(default=None, max_length=200)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    address: str | None = None
    is_active: bool | None = None

    @field_validator("code", "name")
    @classmethod
    def reject_blank_optional_text(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("This value must not be blank.")
        return value.strip() if value is not None else None


class SupplierResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    contact_name: str | None
    email: str | None
    phone: str | None
    address: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class SupplierPage(BaseModel):
    items: list[SupplierResponse]
    offset: int
    limit: int
    total: int


class SupplierTransaction(BaseModel):
    transaction_type: Literal["purchase_order", "goods_received_note", "quotation"]
    reference: str
    status: str
    occurred_at: datetime
    related_id: UUID
    amount: Decimal | None
    currency_code: str | None


class SupplierTransactionPage(BaseModel):
    items: list[SupplierTransaction]
    offset: int
    limit: int
    total: int


class PurchaseRequestItemInput(BaseModel):
    item_id: UUID | None = None
    description: str | None = Field(default=None, max_length=500)
    quantity_requested: Quantity
    estimated_unit_price: NonNegativeAmount | None = None
    currency_code: str | None = Field(default=None, max_length=20)
    notes: str | None = None

    @model_validator(mode="after")
    def validate_request_item(self) -> PurchaseRequestItemInput:
        if self.item_id is None and not (self.description and self.description.strip()):
            raise ValueError("A purchase item needs an item ID or a description.")
        if (self.estimated_unit_price is None) != (self.currency_code is None):
            raise ValueError("Estimated unit price and currency must be supplied together.")
        if self.currency_code is not None and not self.currency_code.strip():
            raise ValueError("Currency code must not be blank.")
        if self.description is not None:
            self.description = self.description.strip()
        if self.currency_code is not None:
            self.currency_code = self.currency_code.strip().upper()
        return self


class PurchaseRequestCreate(BaseModel):
    department_id: UUID | None = None
    items: list[PurchaseRequestItemInput] = Field(default_factory=list, max_length=500)
    notes: str | None = None


class PurchaseRequestItemsCreate(BaseModel):
    items: list[PurchaseRequestItemInput] = Field(min_length=1, max_length=500)


class PurchaseRequestItemResponse(BaseModel):
    id: UUID
    line_number: int
    item_id: UUID | None
    description: str
    quantity_requested: Decimal
    estimated_unit_price: Decimal | None
    currency_code: str | None
    notes: str | None


class PurchaseRequestResponse(BaseModel):
    id: UUID
    reference: str
    requested_by_id: UUID
    department_id: UUID | None
    status: str
    requested_at: datetime
    notes: str | None
    items: list[PurchaseRequestItemResponse]


class PurchaseRequestPage(BaseModel):
    items: list[PurchaseRequestResponse]
    offset: int
    limit: int
    total: int


class PurchaseRequestDecision(BaseModel):
    decision: Literal["Approved", "Rejected"]
    comments: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def require_rejection_reason(self) -> PurchaseRequestDecision:
        if self.decision == "Rejected" and not (self.comments and self.comments.strip()):
            raise ValueError("A rejection decision requires a reason in comments.")
        if self.comments is not None:
            self.comments = self.comments.strip()
        return self


class PurchaseRequestApprovalResponse(BaseModel):
    id: UUID
    purchase_request_id: UUID
    approver_id: UUID
    approver_display_name: str
    decision: str
    decided_at: datetime
    comments: str | None


class PurchaseRequestHistoryEntry(BaseModel):
    id: UUID
    action: str
    actor_id: UUID | None
    created_at: datetime
    before_data: dict[str, object] | None
    after_data: dict[str, object] | None


class SupplierQuotationItemInput(BaseModel):
    purchase_request_item_id: UUID | None = None
    description: str = Field(min_length=1, max_length=500)
    quantity_quoted: Quantity
    unit_price: NonNegativeAmount
    notes: str | None = None

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Description must not be blank.")
        return value.strip()


class SupplierQuotationCreate(BaseModel):
    supplier_id: UUID
    quote_reference: str = Field(min_length=1, max_length=150)
    received_at: AwareDatetime | None = None
    valid_until: date | None = None
    currency_code: str = Field(min_length=1, max_length=20)
    total_amount: NonNegativeAmount | None = None
    document_reference: str | None = Field(default=None, max_length=1000)
    notes: str | None = None
    items: list[SupplierQuotationItemInput] = Field(min_length=1, max_length=500)

    @field_validator("quote_reference", "currency_code")
    @classmethod
    def trim_quote_fields(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This value must not be blank.")
        return value.strip().upper() if value == value.upper() else value.strip()


class SupplierQuotationItemResponse(BaseModel):
    id: UUID
    line_number: int
    purchase_request_item_id: UUID | None
    description: str
    quantity_quoted: Decimal
    unit_price: Decimal
    currency_code: str
    notes: str | None


class SupplierQuotationResponse(BaseModel):
    id: UUID
    purchase_request_id: UUID
    supplier_id: UUID
    supplier_name: str
    quote_reference: str
    received_at: datetime
    valid_until: date | None
    currency_code: str
    total_amount: Decimal | None
    document_reference: str | None
    notes: str | None
    items: list[SupplierQuotationItemResponse]


class SupplierQuotationPage(BaseModel):
    items: list[SupplierQuotationResponse]
    offset: int
    limit: int
    total: int


class PurchaseOrderItemInput(BaseModel):
    purchase_request_item_id: UUID | None = None
    item_id: UUID | None = None
    description: str | None = Field(default=None, max_length=500)
    quantity_ordered: Quantity
    unit_price: NonNegativeAmount | None = None
    currency_code: str | None = Field(default=None, max_length=20)
    notes: str | None = None

    @model_validator(mode="after")
    def validate_order_item(self) -> PurchaseOrderItemInput:
        if (
            self.item_id is None
            and self.purchase_request_item_id is None
            and not (self.description and self.description.strip())
        ):
            raise ValueError("An order item needs an item ID, request line, or description.")
        if (self.unit_price is None) != (self.currency_code is None):
            raise ValueError("Unit price and currency must be supplied together.")
        if self.currency_code is not None and not self.currency_code.strip():
            raise ValueError("Currency code must not be blank.")
        if self.description is not None:
            self.description = self.description.strip()
        if self.currency_code is not None:
            self.currency_code = self.currency_code.strip().upper()
        return self


class PurchaseOrderCreate(BaseModel):
    supplier_id: UUID
    purchase_request_id: UUID | None = None
    supplier_quotation_id: UUID | None = None
    notes: str | None = None


class PurchaseOrderItemsCreate(BaseModel):
    items: list[PurchaseOrderItemInput] = Field(min_length=1, max_length=500)


class PurchaseOrderItemResponse(BaseModel):
    id: UUID
    line_number: int
    purchase_request_item_id: UUID | None
    item_id: UUID | None
    description: str
    quantity_ordered: Decimal
    unit_price: Decimal | None
    currency_code: str | None
    notes: str | None
    quantity_received: Decimal
    quantity_outstanding: Decimal


class PurchaseOrderResponse(BaseModel):
    id: UUID
    reference: str
    supplier_id: UUID
    supplier_name: str
    purchase_request_id: UUID | None
    supplier_quotation_id: UUID | None
    status: str
    ordered_at: datetime | None
    notes: str | None
    items: list[PurchaseOrderItemResponse]


class PurchaseOrderPage(BaseModel):
    items: list[PurchaseOrderResponse]
    offset: int
    limit: int
    total: int


class PurchaseOrderHistoryEntry(PurchaseRequestHistoryEntry):
    pass


class PurchasingCommitment(BaseModel):
    purchase_order_id: UUID
    purchase_order_reference: str
    supplier_id: UUID
    supplier_name: str
    status: str
    ordered_at: datetime
    ordered_amount: Decimal | None
    outstanding_amount: Decimal | None
    currency_code: str | None


class PurchasingCommitmentPage(BaseModel):
    items: list[PurchasingCommitment]
    offset: int
    limit: int
    total: int
