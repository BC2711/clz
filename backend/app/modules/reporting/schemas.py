from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

ReportName = Literal[
    "current-stock",
    "departmental-stock",
    "stock-movements",
    "goods-received",
    "stock-issuing",
    "outstanding-requisitions",
    "approved-rejected-requisitions",
    "low-stock",
    "stocktake-variance",
    "expired-damaged-stock",
    "disposals",
    "user-activity",
]
ReportFormat = Literal["json", "csv", "xlsx", "pdf"]


class ReportResponse(BaseModel):
    report: ReportName
    generated_at: datetime
    filters: dict[str, object]
    columns: list[str]
    rows: list[dict[str, object]]
    offset: int
    limit: int
    total: int


class ReportFilters(BaseModel):
    start_date: date | None = None
    end_date: date | None = None
    category_id: UUID | None = None
    department_id: UUID | None = None
    store_id: UUID | None = None
    item_id: UUID | None = None
    transaction_type: str | None = None
