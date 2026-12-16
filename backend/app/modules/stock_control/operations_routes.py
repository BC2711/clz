from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.disposal.models import (
    DisposalApproval,
    DisposalItem,
    DisposalRequest,
    QuarantineRecord,
)
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.inventory.models import BinLocation, Item, Store
from app.modules.inventory.schemas import StockTransactionResponse
from app.modules.stock_control.models import (
    StockReturn,
    StockReturnItem,
    StockTransaction,
    StockTransfer,
    StockTransferItem,
)
from app.modules.stock_control.operations_service import (
    confirm_stock_return,
    confirm_stock_transfer,
    create_disposal_request,
    create_quarantine_record,
    create_stock_return,
    create_stock_transfer,
    decide_disposal_request,
    entity_history,
    get_disposal_request,
    get_quarantine_record,
    get_stock_return,
    get_stock_transfer,
    inspect_quarantine_record,
    list_disposal_requests,
    list_quarantine_records,
    list_stock_returns,
    list_stock_transfers,
    post_disposal_request,
    stock_transactions_for_disposal,
    stock_transactions_for_return,
    stock_transactions_for_transfer,
)
from app.modules.stock_control.schemas import (
    DisposalApprovalResponse,
    DisposalDecision,
    DisposalItemResponse,
    DisposalRequestCreate,
    DisposalRequestPage,
    DisposalRequestResponse,
    QuarantineCreate,
    QuarantineInspection,
    QuarantinePage,
    QuarantineResponse,
    StockOperationHistoryEntry,
    StockReturnConfirmation,
    StockReturnCreate,
    StockReturnItemResponse,
    StockReturnPage,
    StockReturnResponse,
    StockTransferCreate,
    StockTransferItemResponse,
    StockTransferPage,
    StockTransferResponse,
)

router = APIRouter(tags=["stock operations"])
DatabaseSession = Annotated[Session, Depends(get_db)]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]
ReturnManager = Annotated[AuthenticatedUser, Depends(require_permission("stock_returns:manage"))]
ReturnReader = Annotated[AuthenticatedUser, Depends(require_permission("stock_returns:manage"))]
TransferManager = Annotated[
    AuthenticatedUser, Depends(require_permission("stock_transfers:manage"))
]
TransferReader = Annotated[AuthenticatedUser, Depends(require_permission("stock_transfers:manage"))]
QuarantineManager = Annotated[AuthenticatedUser, Depends(require_permission("quarantine:manage"))]
QuarantineReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "quarantine:manage",
            "disposals:manage",
            "disposals:approve",
        )
    ),
]
DisposalManager = Annotated[AuthenticatedUser, Depends(require_permission("disposals:manage"))]
DisposalReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("disposals:manage", "disposals:approve")),
]
DisposalApprover = Annotated[AuthenticatedUser, Depends(require_permission("disposals:approve"))]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _return_response(session: Session, stock_return: StockReturn) -> StockReturnResponse:
    lines = list(
        session.scalars(
            select(StockReturnItem)
            .where(StockReturnItem.stock_return_id == stock_return.id)
            .order_by(StockReturnItem.line_number)
        )
    )
    return StockReturnResponse(
        id=stock_return.id,
        reference=stock_return.reference,
        department_id=stock_return.department_id,
        stock_issue_id=stock_return.stock_issue_id,
        returned_by_id=stock_return.returned_by_id,
        returned_at=stock_return.returned_at,
        status=stock_return.status,
        posted_at=stock_return.posted_at,
        remarks=stock_return.notes,
        items=[
            StockReturnItemResponse(
                id=line.id,
                item_id=line.item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                stock_issue_item_id=line.stock_issue_item_id,
                quantity_returned=line.quantity_returned,
                quantity_accepted=line.quantity_accepted,
                condition=line.condition_notes,
            )
            for line in lines
        ],
    )


def _transfer_response(
    session: Session,
    transfer: StockTransfer,
) -> StockTransferResponse:
    lines = list(
        session.scalars(
            select(StockTransferItem)
            .where(StockTransferItem.stock_transfer_id == transfer.id)
            .order_by(StockTransferItem.line_number)
        )
    )
    return StockTransferResponse(
        id=transfer.id,
        reference=transfer.reference,
        requested_by_id=transfer.requested_by_id,
        transfer_date=transfer.posted_at or transfer.requested_at,
        status=transfer.status,
        posted_at=transfer.posted_at,
        remarks=transfer.notes,
        items=[
            StockTransferItemResponse(
                id=line.id,
                item_id=line.item_id,
                from_store_id=line.from_store_id,
                from_bin_location_id=line.from_bin_location_id,
                to_store_id=line.to_store_id,
                to_bin_location_id=line.to_bin_location_id,
                quantity_transferred=line.quantity_transferred,
            )
            for line in lines
        ],
    )


def _quarantine_response(record: QuarantineRecord) -> QuarantineResponse:
    return QuarantineResponse(
        id=record.id,
        item_id=record.item_id,
        store_id=record.store_id,
        bin_location_id=record.bin_location_id,
        source_store_id=record.source_store_id,
        source_bin_location_id=record.source_bin_location_id,
        stock_transfer_id=record.stock_transfer_id,
        quantity_quarantined=record.quantity_quarantined,
        quantity_disposed=record.quantity_disposed,
        reason_type=record.reason_type,
        reason=record.reason,
        condition=record.condition,
        status=record.status,
        recorded_at=record.recorded_at,
        recorded_by_id=record.created_by_id,
        inspected_by_id=record.inspected_by_id,
        inspected_at=record.inspected_at,
        inspection_findings=record.inspection_findings,
        recommendation=record.recommendation,
    )


def _disposal_response(
    session: Session,
    disposal: DisposalRequest,
) -> DisposalRequestResponse:
    lines = list(
        session.scalars(
            select(DisposalItem)
            .where(DisposalItem.disposal_request_id == disposal.id)
            .order_by(DisposalItem.line_number)
        )
    )
    approvals = list(
        session.scalars(
            select(DisposalApproval)
            .where(DisposalApproval.disposal_request_id == disposal.id)
            .order_by(DisposalApproval.decided_at, DisposalApproval.id)
        )
    )
    return DisposalRequestResponse(
        id=disposal.id,
        reference=disposal.reference,
        requested_by_id=disposal.requested_by_id,
        status=disposal.status,
        reason=disposal.reason,
        requested_at=disposal.requested_at,
        posted_at=disposal.posted_at,
        disposed_by_id=disposal.disposed_by_id,
        approved_by_id=disposal.approved_by_id,
        approved_at=disposal.approved_at,
        items=[
            DisposalItemResponse(
                id=line.id,
                quarantine_record_id=line.quarantine_record_id,
                item_id=line.item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                quantity_to_dispose=line.quantity_to_dispose,
                notes=line.notes,
            )
            for line in lines
        ],
        approvals=[
            DisposalApprovalResponse(
                id=approval.id,
                approver_id=approval.approver_id,
                decision=approval.decision,
                decided_at=approval.decided_at,
                comments=approval.comments,
            )
            for approval in approvals
        ],
    )


@router.post(
    "/stock-returns",
    response_model=StockReturnResponse,
    status_code=201,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_stock_return_endpoint(
    payload: StockReturnCreate,
    request: Request,
    session: DatabaseSession,
    actor: ReturnManager,
) -> StockReturnResponse:
    return _return_response(
        session,
        create_stock_return(
            session,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get("/stock-returns", response_model=StockReturnPage)
def get_stock_returns(
    session: DatabaseSession,
    _: ReturnReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
    department_id: UUID | None = None,
) -> StockReturnPage:
    rows, total = list_stock_returns(
        session,
        status_filter=status_filter,
        department_id=department_id,
        offset=offset,
        limit=limit,
    )
    return StockReturnPage(
        items=[_return_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/stock-returns/{return_id}", response_model=StockReturnResponse)
def get_stock_return_endpoint(
    return_id: UUID,
    session: DatabaseSession,
    _: ReturnReader,
) -> StockReturnResponse:
    return _return_response(session, get_stock_return(session, return_id))


@router.post(
    "/stock-returns/{return_id}/confirm",
    response_model=StockReturnResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def confirm_stock_return_endpoint(
    return_id: UUID,
    payload: StockReturnConfirmation,
    request: Request,
    session: DatabaseSession,
    actor: ReturnManager,
) -> StockReturnResponse:
    return _return_response(
        session,
        confirm_stock_return(
            session,
            return_id=return_id,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get("/stock-returns/{return_id}/history", response_model=list[StockOperationHistoryEntry])
def get_stock_return_history(
    return_id: UUID,
    session: DatabaseSession,
    _: ReturnReader,
) -> list[StockOperationHistoryEntry]:
    get_stock_return(session, return_id)
    return [
        StockOperationHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in entity_history(session, entity_type="stock_return", entity_id=return_id)
    ]


@router.post(
    "/stock-transfers",
    response_model=StockTransferResponse,
    status_code=201,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_stock_transfer_endpoint(
    payload: StockTransferCreate,
    request: Request,
    session: DatabaseSession,
    actor: TransferManager,
) -> StockTransferResponse:
    return _transfer_response(
        session,
        create_stock_transfer(
            session,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get("/stock-transfers", response_model=StockTransferPage)
def get_stock_transfers(
    session: DatabaseSession,
    _: TransferReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> StockTransferPage:
    rows, total = list_stock_transfers(
        session,
        status_filter=status_filter,
        offset=offset,
        limit=limit,
    )
    return StockTransferPage(
        items=[_transfer_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/stock-transfers/{transfer_id}", response_model=StockTransferResponse)
def get_stock_transfer_endpoint(
    transfer_id: UUID,
    session: DatabaseSession,
    _: TransferReader,
) -> StockTransferResponse:
    return _transfer_response(session, get_stock_transfer(session, transfer_id))


@router.post(
    "/stock-transfers/{transfer_id}/confirm",
    response_model=StockTransferResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def confirm_stock_transfer_endpoint(
    transfer_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: TransferManager,
) -> StockTransferResponse:
    return _transfer_response(
        session,
        confirm_stock_transfer(
            session,
            transfer_id=transfer_id,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get(
    "/stock-transfers/{transfer_id}/ledger",
    response_model=list[StockTransactionResponse],
)
def get_stock_transfer_ledger(
    transfer_id: UUID,
    session: DatabaseSession,
    _: TransferReader,
) -> list[StockTransactionResponse]:
    transactions = stock_transactions_for_transfer(session, transfer_id)
    return [_stock_transaction_response(session, transaction) for transaction in transactions]


@router.get(
    "/stock-transfers/{transfer_id}/history",
    response_model=list[StockOperationHistoryEntry],
)
def get_stock_transfer_history(
    transfer_id: UUID,
    session: DatabaseSession,
    _: TransferReader,
) -> list[StockOperationHistoryEntry]:
    get_stock_transfer(session, transfer_id)
    return [
        StockOperationHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in entity_history(session, entity_type="stock_transfer", entity_id=transfer_id)
    ]


def _stock_transaction_response(
    session: Session,
    transaction: StockTransaction,
) -> StockTransactionResponse:
    item = session.get(Item, transaction.item_id)
    store = session.get(Store, transaction.store_id)
    location = (
        session.get(BinLocation, transaction.bin_location_id)
        if transaction.bin_location_id is not None
        else None
    )
    if item is None or store is None:
        raise RuntimeError("A stock transaction references missing inventory master data.")
    return StockTransactionResponse(
        id=transaction.id,
        item_id=transaction.item_id,
        item_part_number=item.part_number,
        store_id=transaction.store_id,
        store_code=store.code,
        bin_location_id=transaction.bin_location_id,
        bin_location_code=location.code if location is not None else None,
        transaction_type=transaction.movement_type,
        quantity_in=max(transaction.quantity_delta, 0),
        quantity_out=abs(min(transaction.quantity_delta, 0)),
        previous_balance=transaction.previous_balance,
        new_balance=transaction.new_balance,
        reference_number=transaction.reference_number,
        responsible_user_id=transaction.created_by_id,
        transaction_at=transaction.created_at,
        remarks=transaction.note,
    )


@router.get(
    "/stock-returns/{return_id}/ledger",
    response_model=list[StockTransactionResponse],
)
def get_stock_return_ledger(
    return_id: UUID,
    session: DatabaseSession,
    _: ReturnReader,
) -> list[StockTransactionResponse]:
    return [
        _stock_transaction_response(session, transaction)
        for transaction in stock_transactions_for_return(session, return_id)
    ]


@router.post(
    "/quarantine-records",
    response_model=QuarantineResponse,
    status_code=201,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def quarantine_stock(
    payload: QuarantineCreate,
    request: Request,
    session: DatabaseSession,
    actor: QuarantineManager,
) -> QuarantineResponse:
    return _quarantine_response(
        create_quarantine_record(
            session,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        )
    )


@router.get("/quarantine-records", response_model=QuarantinePage)
def get_quarantine_records(
    session: DatabaseSession,
    _: QuarantineReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
    item_id: UUID | None = None,
    store_id: UUID | None = None,
) -> QuarantinePage:
    rows, total = list_quarantine_records(
        session,
        status_filter=status_filter,
        item_id=item_id,
        store_id=store_id,
        offset=offset,
        limit=limit,
    )
    return QuarantinePage(
        items=[_quarantine_response(row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/quarantine-records/{quarantine_id}", response_model=QuarantineResponse)
def get_quarantine_record_endpoint(
    quarantine_id: UUID,
    session: DatabaseSession,
    _: QuarantineReader,
) -> QuarantineResponse:
    return _quarantine_response(get_quarantine_record(session, quarantine_id))


@router.post(
    "/quarantine-records/{quarantine_id}/inspection",
    response_model=QuarantineResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def inspect_quarantine_record_endpoint(
    quarantine_id: UUID,
    payload: QuarantineInspection,
    request: Request,
    session: DatabaseSession,
    actor: QuarantineManager,
) -> QuarantineResponse:
    return _quarantine_response(
        inspect_quarantine_record(
            session,
            quarantine_id=quarantine_id,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        )
    )


@router.get(
    "/quarantine-records/{quarantine_id}/history",
    response_model=list[StockOperationHistoryEntry],
)
def get_quarantine_history(
    quarantine_id: UUID,
    session: DatabaseSession,
    _: QuarantineReader,
) -> list[StockOperationHistoryEntry]:
    get_quarantine_record(session, quarantine_id)
    return [
        StockOperationHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in entity_history(session, entity_type="quarantine_record", entity_id=quarantine_id)
    ]


@router.get(
    "/quarantine-records/{quarantine_id}/ledger",
    response_model=list[StockTransactionResponse],
)
def get_quarantine_ledger(
    quarantine_id: UUID,
    session: DatabaseSession,
    _: QuarantineReader,
) -> list[StockTransactionResponse]:
    record = get_quarantine_record(session, quarantine_id)
    if record.stock_transfer_id is None:
        return []
    return [
        _stock_transaction_response(session, transaction)
        for transaction in stock_transactions_for_transfer(session, record.stock_transfer_id)
    ]


@router.post(
    "/disposal-requests",
    response_model=DisposalRequestResponse,
    status_code=201,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def create_disposal_request_endpoint(
    payload: DisposalRequestCreate,
    request: Request,
    session: DatabaseSession,
    actor: DisposalManager,
) -> DisposalRequestResponse:
    return _disposal_response(
        session,
        create_disposal_request(
            session,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get("/disposal-requests", response_model=DisposalRequestPage)
def get_disposal_requests(
    session: DatabaseSession,
    _: DisposalReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> DisposalRequestPage:
    rows, total = list_disposal_requests(
        session,
        status_filter=status_filter,
        offset=offset,
        limit=limit,
    )
    return DisposalRequestPage(
        items=[_disposal_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/disposal-requests/pending-approval",
    response_model=DisposalRequestPage,
)
def get_pending_disposal_requests(
    session: DatabaseSession,
    _: DisposalApprover,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> DisposalRequestPage:
    rows, total = list_disposal_requests(
        session,
        status_filter="Pending Approval",
        offset=offset,
        limit=limit,
    )
    return DisposalRequestPage(
        items=[_disposal_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get("/disposal-requests/{request_id}", response_model=DisposalRequestResponse)
def get_disposal_request_endpoint(
    request_id: UUID,
    session: DatabaseSession,
    _: DisposalReader,
) -> DisposalRequestResponse:
    return _disposal_response(session, get_disposal_request(session, request_id))


@router.post(
    "/disposal-requests/{request_id}/decision",
    response_model=DisposalRequestResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def decide_disposal_request_endpoint(
    request_id: UUID,
    payload: DisposalDecision,
    request: Request,
    session: DatabaseSession,
    actor: DisposalApprover,
) -> DisposalRequestResponse:
    disposal = decide_disposal_request(
        session,
        request_id=request_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _disposal_response(session, disposal)


@router.post(
    "/disposal-requests/{request_id}/complete",
    response_model=DisposalRequestResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def complete_disposal_request_endpoint(
    request_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: DisposalManager,
) -> DisposalRequestResponse:
    disposal = post_disposal_request(
        session,
        request_id=request_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _disposal_response(session, disposal)


@router.get(
    "/disposal-requests/{request_id}/history",
    response_model=list[StockOperationHistoryEntry],
)
def get_disposal_history(
    request_id: UUID,
    session: DatabaseSession,
    _: DisposalReader,
) -> list[StockOperationHistoryEntry]:
    get_disposal_request(session, request_id)
    return [
        StockOperationHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in entity_history(session, entity_type="disposal_request", entity_id=request_id)
    ]


@router.get(
    "/disposal-requests/{request_id}/ledger",
    response_model=list[StockTransactionResponse],
)
def get_disposal_ledger(
    request_id: UUID,
    session: DatabaseSession,
    _: DisposalReader,
) -> list[StockTransactionResponse]:
    return [
        _stock_transaction_response(session, transaction)
        for transaction in stock_transactions_for_disposal(session, request_id)
    ]
