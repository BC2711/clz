from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import (
    PurchaseOrder,
    PurchaseRequest,
    PurchaseRequestItem,
    Supplier,
    SupplierQuotation,
    SupplierQuotationItem,
)
from app.modules.procurement.purchasing_service import (
    add_purchase_order_items,
    add_purchase_request_items,
    create_purchase_order,
    create_purchase_request,
    create_supplier_quotation,
    decide_purchase_request,
    list_purchase_orders,
    list_purchase_requests,
    list_supplier_quotations,
    place_purchase_order,
    purchase_order_history,
    purchase_order_lines,
    purchase_request_approvals,
    purchase_request_history,
    purchasing_commitments,
    submit_purchase_request,
)
from app.modules.procurement.schemas import (
    PurchaseOrderCreate,
    PurchaseOrderHistoryEntry,
    PurchaseOrderItemResponse,
    PurchaseOrderItemsCreate,
    PurchaseOrderPage,
    PurchaseOrderResponse,
    PurchaseRequestApprovalResponse,
    PurchaseRequestCreate,
    PurchaseRequestDecision,
    PurchaseRequestHistoryEntry,
    PurchaseRequestItemsCreate,
    PurchaseRequestPage,
    PurchaseRequestResponse,
    PurchasingCommitment,
    PurchasingCommitmentPage,
    SupplierCreate,
    SupplierPage,
    SupplierQuotationCreate,
    SupplierQuotationItemResponse,
    SupplierQuotationPage,
    SupplierQuotationResponse,
    SupplierResponse,
    SupplierTransactionPage,
    SupplierUpdate,
)
from app.modules.procurement.supplier_service import (
    audit_supplier_report,
    create_supplier,
    deactivate_supplier,
    get_supplier,
    list_suppliers,
    supplier_history,
    supplier_transactions,
    update_supplier,
)

router = APIRouter(tags=["procurement"])
DatabaseSession = Annotated[Session, Depends(get_db)]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]
SupplierManager = Annotated[AuthenticatedUser, Depends(require_permission("suppliers:manage"))]
SupplierReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("suppliers:read", "suppliers:manage")),
]
PurchaseRequestManager = Annotated[
    AuthenticatedUser, Depends(require_permission("purchase_requests:manage"))
]
PurchaseRequestReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "purchase_requests:manage",
            "expenditure_requests:read",
            "expenditure_requests:review",
        )
    ),
]
ExpenditureReviewer = Annotated[
    AuthenticatedUser, Depends(require_permission("expenditure_requests:review"))
]
PurchaseOrderManager = Annotated[
    AuthenticatedUser, Depends(require_permission("purchase_orders:manage"))
]
PurchaseOrderReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("purchase_orders:read", "purchase_orders:manage")),
]
OutstandingOrderReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "purchase_orders:read_outstanding",
            "purchase_orders:manage",
            "goods_receiving:manage",
        )
    ),
]
QuotationManager = Annotated[
    AuthenticatedUser, Depends(require_permission("supplier_quotations:manage"))
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _audit_response(row: AuditLog) -> PurchaseRequestHistoryEntry:
    return PurchaseRequestHistoryEntry(
        id=row.id,
        action=row.action,
        actor_id=row.actor_id,
        created_at=row.created_at,
        before_data=row.before_data,
        after_data=row.after_data,
    )


def _purchase_request_response(
    session: Session,
    purchase_request: PurchaseRequest,
) -> PurchaseRequestResponse:
    lines = list(
        session.scalars(
            select(PurchaseRequestItem)
            .where(PurchaseRequestItem.purchase_request_id == purchase_request.id)
            .order_by(PurchaseRequestItem.line_number)
        )
    )
    return PurchaseRequestResponse(
        id=purchase_request.id,
        reference=purchase_request.reference,
        requested_by_id=purchase_request.requested_by_id,
        department_id=purchase_request.department_id,
        status=purchase_request.status,
        requested_at=purchase_request.requested_at,
        notes=purchase_request.notes,
        items=[
            {
                "id": line.id,
                "line_number": line.line_number,
                "item_id": line.item_id,
                "description": line.description,
                "quantity_requested": line.quantity_requested,
                "estimated_unit_price": line.estimated_unit_price,
                "currency_code": line.currency_code,
                "notes": line.notes,
            }
            for line in lines
        ],
    )


def _purchase_order_response(
    session: Session,
    purchase_order: PurchaseOrder,
) -> PurchaseOrderResponse:
    supplier = session.get(Supplier, purchase_order.supplier_id)
    if supplier is None:
        raise RuntimeError("A purchase order has no supplier.")
    lines = purchase_order_lines(session, purchase_order.id)
    return PurchaseOrderResponse(
        id=purchase_order.id,
        reference=purchase_order.reference,
        supplier_id=purchase_order.supplier_id,
        supplier_name=supplier.name,
        purchase_request_id=purchase_order.purchase_request_id,
        supplier_quotation_id=purchase_order.supplier_quotation_id,
        status=purchase_order.status,
        ordered_at=purchase_order.ordered_at,
        notes=purchase_order.notes,
        items=[
            PurchaseOrderItemResponse(
                id=line.id,
                line_number=line.line_number,
                purchase_request_item_id=line.purchase_request_item_id,
                item_id=line.item_id,
                description=line.description,
                quantity_ordered=line.quantity_ordered,
                unit_price=line.unit_price,
                currency_code=line.currency_code,
                notes=line.notes,
                quantity_received=received,
                quantity_outstanding=outstanding,
            )
            for line, received, outstanding in lines
        ],
    )


def _quotation_response(
    session: Session,
    quotation: SupplierQuotation,
) -> SupplierQuotationResponse:
    supplier = session.get(Supplier, quotation.supplier_id)
    if supplier is None:
        raise RuntimeError("A supplier quotation has no supplier.")
    lines = list(
        session.scalars(
            select(SupplierQuotationItem)
            .where(SupplierQuotationItem.supplier_quotation_id == quotation.id)
            .order_by(SupplierQuotationItem.line_number)
        )
    )
    return SupplierQuotationResponse(
        id=quotation.id,
        purchase_request_id=quotation.purchase_request_id,
        supplier_id=quotation.supplier_id,
        supplier_name=supplier.name,
        quote_reference=quotation.quote_reference,
        received_at=quotation.received_at,
        valid_until=quotation.valid_until,
        currency_code=quotation.currency_code,
        total_amount=quotation.total_amount,
        document_reference=quotation.document_reference,
        notes=quotation.notes,
        items=[
            SupplierQuotationItemResponse(
                id=line.id,
                line_number=line.line_number,
                purchase_request_item_id=line.purchase_request_item_id,
                description=line.description,
                quantity_quoted=line.quantity_quoted,
                unit_price=line.unit_price,
                currency_code=line.currency_code,
                notes=line.notes,
            )
            for line in lines
        ],
    )


@router.post(
    "/suppliers",
    response_model=SupplierResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def register_supplier(
    payload: SupplierCreate,
    request: Request,
    session: DatabaseSession,
    actor: SupplierManager,
) -> Supplier:
    return create_supplier(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )


@router.get("/suppliers", response_model=SupplierPage)
def get_suppliers(
    session: DatabaseSession,
    _: SupplierReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    search: Annotated[str | None, Query(max_length=200)] = None,
    active_only: bool | None = None,
) -> SupplierPage:
    rows, total = list_suppliers(
        session,
        search=search,
        active_only=active_only,
        offset=offset,
        limit=limit,
    )
    return SupplierPage(items=rows, offset=offset, limit=limit, total=total)


@router.get("/suppliers/{supplier_id}", response_model=SupplierResponse)
def get_supplier_details(
    supplier_id: UUID,
    session: DatabaseSession,
    _: SupplierReader,
) -> Supplier:
    return get_supplier(session, supplier_id)


@router.patch(
    "/suppliers/{supplier_id}",
    response_model=SupplierResponse,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
)
def edit_supplier(
    supplier_id: UUID,
    payload: SupplierUpdate,
    request: Request,
    session: DatabaseSession,
    actor: SupplierManager,
) -> Supplier:
    return update_supplier(
        session,
        supplier_id=supplier_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )


@router.delete(
    "/suppliers/{supplier_id}",
    response_model=SupplierResponse,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
)
def deactivate_supplier_endpoint(
    supplier_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: SupplierManager,
) -> Supplier:
    return deactivate_supplier(
        session,
        supplier_id=supplier_id,
        actor=actor,
        remote_address=_remote_address(request),
    )


@router.get(
    "/suppliers/{supplier_id}/transactions",
    response_model=SupplierTransactionPage,
)
def get_supplier_transactions(
    supplier_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: SupplierReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> SupplierTransactionPage:
    rows, total = supplier_transactions(
        session,
        supplier_id=supplier_id,
        offset=offset,
        limit=limit,
    )
    audit_supplier_report(
        session,
        actor=actor,
        remote_address=_remote_address(request),
        supplier_id=supplier_id,
        event_count=total,
    )
    return SupplierTransactionPage(items=rows, offset=offset, limit=limit, total=total)


@router.post(
    "/purchase-requests",
    response_model=PurchaseRequestResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_purchase_request_endpoint(
    payload: PurchaseRequestCreate,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseRequestManager,
) -> PurchaseRequestResponse:
    purchase_request = create_purchase_request(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_request_response(session, purchase_request)


@router.get("/purchase-requests", response_model=PurchaseRequestPage)
def get_purchase_requests(
    session: DatabaseSession,
    _: PurchaseRequestReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
    department_id: UUID | None = None,
) -> PurchaseRequestPage:
    rows, total = list_purchase_requests(
        session,
        status_filter=status_filter,
        department_id=department_id,
        offset=offset,
        limit=limit,
    )
    return PurchaseRequestPage(
        items=[_purchase_request_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/purchase-requests/pending-finance-approval",
    response_model=PurchaseRequestPage,
)
def get_requests_pending_finance_approval(
    session: DatabaseSession,
    _: ExpenditureReviewer,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> PurchaseRequestPage:
    rows, total = list_purchase_requests(
        session,
        status_filter="Pending Finance Approval",
        department_id=None,
        offset=offset,
        limit=limit,
    )
    return PurchaseRequestPage(
        items=[_purchase_request_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/purchase-requests/{request_id}",
    response_model=PurchaseRequestResponse,
)
def get_purchase_request(
    request_id: UUID,
    session: DatabaseSession,
    _: PurchaseRequestReader,
) -> PurchaseRequestResponse:
    purchase_request = session.get(PurchaseRequest, request_id)
    if purchase_request is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "PURCHASE_REQUEST_NOT_FOUND",
                "message": "The purchase request was not found.",
            },
        )
    return _purchase_request_response(session, purchase_request)


@router.post(
    "/purchase-requests/{request_id}/items",
    response_model=PurchaseRequestResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def append_purchase_request_items(
    request_id: UUID,
    payload: PurchaseRequestItemsCreate,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseRequestManager,
) -> PurchaseRequestResponse:
    purchase_request = add_purchase_request_items(
        session,
        request_id=request_id,
        payload=payload.items,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_request_response(session, purchase_request)


@router.post(
    "/purchase-requests/{request_id}/submit",
    response_model=PurchaseRequestResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def submit_purchase_request_endpoint(
    request_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseRequestManager,
) -> PurchaseRequestResponse:
    purchase_request = submit_purchase_request(
        session,
        request_id=request_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_request_response(session, purchase_request)


@router.post(
    "/purchase-requests/{request_id}/finance-decision",
    response_model=PurchaseRequestResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def decide_purchase_request_endpoint(
    request_id: UUID,
    payload: PurchaseRequestDecision,
    request: Request,
    session: DatabaseSession,
    actor: ExpenditureReviewer,
) -> PurchaseRequestResponse:
    purchase_request = decide_purchase_request(
        session,
        request_id=request_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_request_response(session, purchase_request)


@router.get(
    "/purchase-requests/{request_id}/approvals",
    response_model=list[PurchaseRequestApprovalResponse],
)
def get_purchase_request_approvals(
    request_id: UUID,
    session: DatabaseSession,
    _: PurchaseRequestReader,
) -> list[PurchaseRequestApprovalResponse]:
    return [
        PurchaseRequestApprovalResponse(
            id=approval.id,
            purchase_request_id=approval.purchase_request_id,
            approver_id=approval.approver_id,
            approver_display_name=user.display_name,
            decision=approval.decision,
            decided_at=approval.decided_at,
            comments=approval.comments,
        )
        for approval, user in purchase_request_approvals(session, request_id)
    ]


@router.get(
    "/purchase-requests/{request_id}/history",
    response_model=list[PurchaseRequestHistoryEntry],
)
def get_purchase_request_history(
    request_id: UUID,
    session: DatabaseSession,
    _: PurchaseRequestReader,
) -> list[PurchaseRequestHistoryEntry]:
    return [_audit_response(row) for row in purchase_request_history(session, request_id)]


@router.post(
    "/purchase-requests/{request_id}/quotations",
    response_model=SupplierQuotationResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def record_supplier_quotation(
    request_id: UUID,
    payload: SupplierQuotationCreate,
    request: Request,
    session: DatabaseSession,
    actor: QuotationManager,
) -> SupplierQuotationResponse:
    quotation = create_supplier_quotation(
        session,
        request_id=request_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _quotation_response(session, quotation)


@router.get(
    "/purchase-requests/{request_id}/quotations",
    response_model=SupplierQuotationPage,
)
def get_supplier_quotations(
    request_id: UUID,
    session: DatabaseSession,
    _: PurchaseRequestReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> SupplierQuotationPage:
    rows, total = list_supplier_quotations(
        session,
        request_id=request_id,
        offset=offset,
        limit=limit,
    )
    return SupplierQuotationPage(
        items=[_quotation_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.post(
    "/purchase-orders",
    response_model=PurchaseOrderResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_purchase_order_endpoint(
    payload: PurchaseOrderCreate,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseOrderManager,
) -> PurchaseOrderResponse:
    purchase_order = create_purchase_order(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_order_response(session, purchase_order)


@router.post(
    "/purchase-orders/{order_id}/items",
    response_model=PurchaseOrderResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def append_purchase_order_items(
    order_id: UUID,
    payload: PurchaseOrderItemsCreate,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseOrderManager,
) -> PurchaseOrderResponse:
    purchase_order = add_purchase_order_items(
        session,
        order_id=order_id,
        payload=payload.items,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_order_response(session, purchase_order)


@router.post(
    "/purchase-orders/{order_id}/place",
    response_model=PurchaseOrderResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def place_purchase_order_endpoint(
    order_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: PurchaseOrderManager,
) -> PurchaseOrderResponse:
    purchase_order = place_purchase_order(
        session,
        order_id=order_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _purchase_order_response(session, purchase_order)


@router.get("/purchase-orders", response_model=PurchaseOrderPage)
def get_purchase_orders(
    session: DatabaseSession,
    _: PurchaseOrderReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    supplier_id: UUID | None = None,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> PurchaseOrderPage:
    rows, total = list_purchase_orders(
        session,
        supplier_id=supplier_id,
        status_filter=status_filter,
        outstanding_only=False,
        offset=offset,
        limit=limit,
    )
    return PurchaseOrderPage(
        items=[_purchase_order_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/purchase-orders/outstanding", response_model=PurchaseOrderPage)
def get_outstanding_purchase_orders(
    session: DatabaseSession,
    _: OutstandingOrderReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    supplier_id: UUID | None = None,
) -> PurchaseOrderPage:
    rows, total = list_purchase_orders(
        session,
        supplier_id=supplier_id,
        status_filter=None,
        outstanding_only=True,
        offset=offset,
        limit=limit,
    )
    return PurchaseOrderPage(
        items=[_purchase_order_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/purchase-orders/commitments", response_model=PurchasingCommitmentPage)
def get_purchasing_commitments(
    session: DatabaseSession,
    _: PurchaseOrderReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> PurchasingCommitmentPage:
    rows, total = purchasing_commitments(session, offset=offset, limit=limit)
    return PurchasingCommitmentPage(
        items=[
            PurchasingCommitment(
                purchase_order_id=order.id,
                purchase_order_reference=order.reference,
                supplier_id=supplier.id,
                supplier_name=supplier.name,
                status=order.status,
                ordered_at=order.ordered_at,
                ordered_amount=ordered_amount,
                outstanding_amount=outstanding_amount,
                currency_code=currency_code,
            )
            for order, supplier, ordered_amount, outstanding_amount, currency_code in rows
            if order.ordered_at is not None
        ],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/purchase-orders/{order_id}", response_model=PurchaseOrderResponse)
def get_purchase_order(
    order_id: UUID,
    session: DatabaseSession,
    _: PurchaseOrderReader,
) -> PurchaseOrderResponse:
    purchase_order = session.get(PurchaseOrder, order_id)
    if purchase_order is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "PURCHASE_ORDER_NOT_FOUND",
                "message": "The purchase order was not found.",
            },
        )
    return _purchase_order_response(session, purchase_order)


@router.get(
    "/purchase-orders/{order_id}/history",
    response_model=list[PurchaseOrderHistoryEntry],
)
def get_purchase_order_history(
    order_id: UUID,
    session: DatabaseSession,
    _: PurchaseOrderReader,
) -> list[PurchaseOrderHistoryEntry]:
    return [_audit_response(row) for row in purchase_order_history(session, order_id)]


@router.get(
    "/suppliers/{supplier_id}/audit-history",
    response_model=list[PurchaseRequestHistoryEntry],
)
def get_supplier_audit_history(
    supplier_id: UUID,
    session: DatabaseSession,
    _: SupplierReader,
) -> list[PurchaseRequestHistoryEntry]:
    return [_audit_response(row) for row in supplier_history(session, supplier_id=supplier_id)]
