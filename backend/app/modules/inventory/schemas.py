from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

_QUANTITY_QUANTUM = Decimal("0.000001")
StockQuantity = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=6)]


def _serialize_quantity(value: Decimal | None) -> Decimal | None:
    return value.quantize(_QUANTITY_QUANTUM) if value is not None else None


class StockStatus(StrEnum):
    IN_STOCK = "in_stock"
    LOW_STOCK = "low_stock"
    OUT_OF_STOCK = "out_of_stock"


StockTransactionType = Literal["receipt", "issue", "return", "transfer", "adjustment", "disposal"]


class ItemCreate(BaseModel):
    part_number: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=300)
    description: str | None = None
    category_id: UUID | None = None
    unit_id: UUID
    minimum_stock_level: Decimal = Field(
        default=Decimal("0"), ge=0, max_digits=20, decimal_places=6
    )
    maximum_stock_level: Decimal | None = Field(default=None, ge=0, max_digits=20, decimal_places=6)
    expiry_date: date | None = None
    supplier_id: UUID | None = None

    @model_validator(mode="after")
    def check_stock_limits(self) -> "ItemCreate":
        if (
            self.maximum_stock_level is not None
            and self.maximum_stock_level < self.minimum_stock_level
        ):
            raise ValueError("Maximum stock level must not be below the minimum.")
        if not self.part_number.strip() or not self.name.strip():
            raise ValueError("Part number and item name must not be blank.")
        return self


class ItemUpdate(BaseModel):
    part_number: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = None
    category_id: UUID | None = None
    unit_id: UUID | None = None
    minimum_stock_level: Decimal | None = Field(default=None, ge=0, max_digits=20, decimal_places=6)
    maximum_stock_level: Decimal | None = Field(default=None, ge=0, max_digits=20, decimal_places=6)
    expiry_date: date | None = None
    supplier_id: UUID | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def check_nonblank_strings(self) -> "ItemUpdate":
        if self.part_number is not None and not self.part_number.strip():
            raise ValueError("Part number must not be blank.")
        if self.name is not None and not self.name.strip():
            raise ValueError("Item name must not be blank.")
        return self


class ItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    part_number: str
    name: str
    description: str | None
    category_id: UUID | None
    unit_id: UUID
    minimum_stock_level: Decimal
    maximum_stock_level: Decimal | None
    expiry_date: date | None
    supplier_id: UUID | None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    @field_serializer("minimum_stock_level", "maximum_stock_level")
    def serialize_stock_limits(self, value: Decimal | None) -> Decimal | None:
        return _serialize_quantity(value)


class ItemListEntry(ItemResponse):
    quantity_on_hand: Decimal
    stock_status: StockStatus


class ItemListResponse(BaseModel):
    items: list[ItemListEntry]
    offset: int
    limit: int
    total: int


class CategoryCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    parent_id: UUID | None = None


class CategoryUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    parent_id: UUID | None = None
    is_active: bool | None = None


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None
    parent_id: UUID | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class UnitCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=100)
    symbol: str | None = Field(default=None, max_length=30)


class UnitUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    symbol: str | None = Field(default=None, max_length=30)
    is_active: bool | None = None


class UnitResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    symbol: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class StoreCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None


class StoreUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    is_active: bool | None = None


class StoreResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class BinLocationCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str | None = Field(default=None, max_length=200)
    is_quarantine: bool = False


class BinLocationUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None
    is_quarantine: bool | None = None


class BinLocationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    store_id: UUID
    code: str
    name: str | None
    is_active: bool
    is_quarantine: bool
    created_at: datetime
    updated_at: datetime


class StockBalanceResponse(BaseModel):
    item_id: UUID
    item_part_number: str
    item_name: str
    minimum_stock_level: Decimal
    store_id: UUID
    store_code: str
    bin_location_id: UUID | None
    bin_location_code: str | None
    quantity_on_hand: Decimal
    stock_status: StockStatus
    updated_at: datetime

    @field_serializer("minimum_stock_level", "quantity_on_hand")
    def serialize_quantities(self, value: Decimal) -> Decimal:
        return value.quantize(_QUANTITY_QUANTUM)


class StockTransactionResponse(BaseModel):
    id: UUID
    item_id: UUID
    item_part_number: str
    store_id: UUID
    store_code: str
    bin_location_id: UUID | None
    bin_location_code: str | None
    transaction_type: str
    quantity_in: Decimal
    quantity_out: Decimal
    previous_balance: Decimal
    new_balance: Decimal
    reference_number: str
    responsible_user_id: UUID | None
    transaction_at: datetime
    remarks: str | None

    @field_serializer("quantity_in", "quantity_out", "previous_balance", "new_balance")
    def serialize_quantities(self, value: Decimal) -> Decimal:
        return value.quantize(_QUANTITY_QUANTUM)


class InventoryConventions(BaseModel):
    part_number_pattern: str | None = Field(default=None, max_length=200)
    bin_location_pattern: str | None = Field(default=None, max_length=200)


class ReorderFormula(BaseModel):
    expression: str | None = Field(default=None, max_length=200)

    @field_validator("expression")
    @classmethod
    def reject_blank_expression(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("A reorder formula must not be blank.")
        return value.strip() if value is not None else None


class ReplenishmentLocation(BaseModel):
    store_id: UUID
    store_code: str
    bin_location_id: UUID | None
    bin_location_code: str | None
    quantity_on_hand: StockQuantity


class ReplenishmentItem(BaseModel):
    item_id: UUID
    part_number: str
    description: str
    category_id: UUID | None
    category: str | None
    current_quantity: StockQuantity
    minimum_level: StockQuantity
    suggested_reorder_quantity: StockQuantity
    supplier_id: UUID | None
    supplier: str | None
    locations: list[ReplenishmentLocation]


class ReplenishmentReport(BaseModel):
    generated_at: datetime
    formula: str
    items: list[ReplenishmentItem]
    offset: int
    limit: int
    total: int
