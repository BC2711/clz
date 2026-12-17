from __future__ import annotations

from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.identity.models import Department, User
from app.modules.inventory.models import Item, Unit
from app.modules.procurement.models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
    PurchaseOrder,
    Supplier,
)
from app.modules.requisitions.models import (
    ApprovalRecord,
    Requisition,
    RequisitionItem,
    StockIssue,
    StockIssueItem,
)
from app.modules.requisitions.schemas import (
    ApprovalDecision,
    ApprovalResponse,
    AvailableStockResponse,
    GoodsReceivedItemResponse,
    GoodsReceivedNoteCreate,
    GoodsReceivedNotePage,
    GoodsReceivedNoteResponse,
    RejectionDecision,
    RequisitionCreate,
    RequisitionHistoryEntry,
    RequisitionItemResponse,
    RequisitionItemsCreate,
    RequisitionPage,
    RequisitionResponse,
    StockIssueCreate,
    StockIssueItemResponse,
    StockIssuePage,
    StockIssueResponse,
)
from app.modules.requisitions.service import (
    add_requisition_items,
    approval_history,
    available_stock,
    cancel_requisition,
    create_goods_received_note,
    create_requisition,
    create_stock_issue,
    decide_requisition,
    get_requisition,
    list_requisitions,
    post_goods_received_note,
    post_stock_issue,
    requisition_history,
    submit_requisition,
)

router = APIRouter()
DatabaseSession = Annotated[Session, Depends(get_db)]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]
RequisitionCreator = Annotated[
    AuthenticatedUser,
    Depends(require_permission("requisitions:create")),
]
RequisitionReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "requisitions:read",
            "requisitions:read_approved",
            "requisitions:read_own",
        )
    ),
]
RequisitionReviewer = Annotated[
    AuthenticatedUser,
    Depends(require_permission("requisitions:review")),
]
StoresIssuer = Annotated[
    AuthenticatedUser,
    Depends(require_permission("stock_issues:post")),
]
GoodsReceiver = Annotated[
    AuthenticatedUser,
    Depends(require_permission("goods_receiving:manage")),
]
GoodsReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("goods_receiving:manage", "inventory:read")),
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _requisition_responses(
    session: Session,
    requisitions: list[Requisition],
) -> list[RequisitionResponse]:
    if not requisitions:
        return []

    requisition_ids = {row.id for row in requisitions}
    requester_ids = {row.requested_by_id for row in requisitions}
    department_ids = {row.department_id for row in requisitions}
    approval_rows = list(
        session.scalars(
            select(ApprovalRecord)
            .where(ApprovalRecord.requisition_id.in_(requisition_ids))
            .order_by(ApprovalRecord.decided_at, ApprovalRecord.id)
        )
    )
    approver_ids = {row.approver_id for row in approval_rows}
    users = {
        row.id: row
        for row in session.scalars(
            select(User).where(User.id.in_(requester_ids | approver_ids))
        )
    }
    departments = {
        row.id: row
        for row in session.scalars(select(Department).where(Department.id.in_(department_ids)))
    }
    line_rows = session.execute(
        select(RequisitionItem, Item, Unit)
        .join(Item, Item.id == RequisitionItem.item_id)
        .join(Unit, Unit.id == Item.unit_id)
        .where(RequisitionItem.requisition_id.in_(requisition_ids))
        .order_by(RequisitionItem.requisition_id, RequisitionItem.line_number)
    ).all()
    lines_by_requisition: dict[UUID, list[RequisitionItemResponse]] = {
        requisition_id: [] for requisition_id in requisition_ids
    }
    line_ids = {line.id for line, _, _ in line_rows}
    issued_quantities = {
        line_id: quantity
        for line_id, quantity in session.execute(
            select(
                StockIssueItem.requisition_item_id,
                func.coalesce(func.sum(StockIssueItem.quantity_issued), Decimal("0")),
            )
            .join(StockIssue, StockIssue.id == StockIssueItem.stock_issue_id)
            .where(
                StockIssue.requisition_id.in_(requisition_ids),
                StockIssue.posted_at.is_not(None),
                StockIssueItem.requisition_item_id.in_(line_ids),
            )
            .group_by(StockIssueItem.requisition_item_id)
        )
    }
    for line, item, unit in line_rows:
        lines_by_requisition[line.requisition_id].append(
            RequisitionItemResponse(
                id=line.id,
                line_number=line.line_number,
                item_id=line.item_id,
                item_part_number=item.part_number,
                item_name=item.name,
                unit_name=unit.symbol or unit.name,
                quantity_requested=line.quantity_requested,
                quantity_issued=issued_quantities.get(line.id, Decimal("0.000000")),
                notes=line.notes,
            )
        )

    latest_approvals: dict[UUID, ApprovalRecord] = {}
    for approval in approval_rows:
        if approval.requisition_id is not None:
            latest_approvals[approval.requisition_id] = approval

    responses: list[RequisitionResponse] = []
    for requisition in requisitions:
        requester = users.get(requisition.requested_by_id)
        department = departments.get(requisition.department_id)
        if requester is None or department is None:
            raise RuntimeError("A requisition references a missing user or department.")
        approval = latest_approvals.get(requisition.id)
        approver = users.get(approval.approver_id) if approval is not None else None
        if approval is not None and approver is None:
            raise RuntimeError("An approval record references a missing user.")
        responses.append(
            RequisitionResponse(
                id=requisition.id,
                reference=requisition.reference,
                requested_by_id=requisition.requested_by_id,
                requested_by_display_name=requester.display_name,
                department_id=requisition.department_id,
                department_name=department.name,
                status=requisition.status,
                requested_at=requisition.requested_at,
                notes=requisition.notes,
                rejection_reason=(
                    approval.comments
                    if approval is not None and approval.decision == "Rejected"
                    else None
                ),
                latest_approval=(
                    ApprovalResponse(
                        id=approval.id,
                        approver_id=approval.approver_id,
                        approver_username=approver.username,
                        approver_display_name=approver.display_name,
                        decision=approval.decision,
                        decided_at=approval.decided_at,
                        comments=approval.comments,
                    )
                    if approval is not None and approver is not None
                    else None
                ),
                items=lines_by_requisition[requisition.id],
            )
        )
    return responses


def _requisition_response(session: Session, requisition: Requisition) -> RequisitionResponse:
    return _requisition_responses(session, [requisition])[0]


def _goods_received_response(
    session: Session,
    note: GoodsReceivedNote,
) -> GoodsReceivedNoteResponse:
    purchase_order = (
        session.get(PurchaseOrder, note.purchase_order_id)
        if note.purchase_order_id is not None
        else None
    )
    supplier = session.get(Supplier, note.supplier_id)
    if supplier is None:
        raise RuntimeError("A goods received note references a missing supplier.")
    rows = list(
        session.scalars(
            select(GoodsReceivedItem)
            .where(GoodsReceivedItem.goods_received_note_id == note.id)
            .order_by(GoodsReceivedItem.line_number)
        )
    )
    receiver = session.get(User, note.received_by_id)
    if receiver is None:
        raise RuntimeError("A goods received note references a missing user.")
    item_ids = {row.item_id for row in rows}
    items = {item.id: item for item in session.scalars(select(Item).where(Item.id.in_(item_ids)))}
    return GoodsReceivedNoteResponse(
        id=note.id,
        reference=note.reference,
        supplier_id=note.supplier_id,
        supplier_name=supplier.name,
        purchase_order_id=note.purchase_order_id,
        purchase_order_number=purchase_order.reference if purchase_order is not None else None,
        receiving_store_id=note.receiving_store_id,
        received_by_id=note.received_by_id,
        received_by_display_name=receiver.display_name,
        received_at=note.received_at,
        delivery_reference=note.supplier_document_reference,
        status=note.status,
        posted_at=note.posted_at,
        remarks=note.notes,
        items=[
            GoodsReceivedItemResponse(
                id=row.id,
                line_number=row.line_number,
                item_id=row.item_id,
                part_number=items[row.item_id].part_number,
                description=(
                    row.description or items[row.item_id].description or items[row.item_id].name
                ),
                purchase_order_item_id=row.purchase_order_item_id,
                quantity_ordered=row.quantity_ordered,
                quantity_received=row.quantity_delivered,
                quantity_damaged=row.quantity_rejected,
                quantity_accepted=row.quantity_accepted,
                quantity_missing=row.quantity_missing,
                bin_location_id=row.bin_location_id,
                remarks=row.condition_notes,
            )
            for row in rows
        ],
    )


def _stock_issue_response(session: Session, issue: StockIssue) -> StockIssueResponse:
    lines = list(
        session.scalars(
            select(StockIssueItem)
            .where(StockIssueItem.stock_issue_id == issue.id)
            .order_by(StockIssueItem.line_number)
        )
    )
    issuer = session.get(User, issue.issued_by_id)
    if issuer is None:
        raise RuntimeError("A stock issue references a missing user.")
    return StockIssueResponse(
        id=issue.id,
        reference=issue.reference,
        requisition_id=issue.requisition_id,
        department_id=issue.department_id,
        issued_by_id=issue.issued_by_id,
        issued_by_display_name=issuer.display_name,
        status=issue.status,
        issued_at=issue.issued_at,
        posted_at=issue.posted_at,
        remarks=issue.notes,
        items=[
            StockIssueItemResponse(
                id=line.id,
                line_number=line.line_number,
                requisition_item_id=line.requisition_item_id,
                item_id=line.item_id,
                quantity_issued=line.quantity_issued,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                remarks=line.notes,
            )
            for line in lines
            if line.requisition_item_id is not None
        ],
    )


@router.post(
    "/requisitions",
    response_model=RequisitionResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    tags=["requisitions"],
)
def create_requisition_endpoint(
    payload: RequisitionCreate,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionCreator,
) -> RequisitionResponse:
    requisition = create_requisition(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.post(
    "/requisitions/{requisition_id}/items",
    response_model=RequisitionResponse,
    tags=["requisitions"],
)
def add_requisition_items_endpoint(
    requisition_id: UUID,
    payload: RequisitionItemsCreate,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionCreator,
) -> RequisitionResponse:
    requisition = add_requisition_items(
        session,
        requisition_id=requisition_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.post(
    "/requisitions/{requisition_id}/submit",
    response_model=RequisitionResponse,
    tags=["requisitions"],
)
def submit_requisition_endpoint(
    requisition_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionCreator,
) -> RequisitionResponse:
    requisition = submit_requisition(
        session,
        requisition_id=requisition_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.get(
    "/requisitions",
    response_model=RequisitionPage,
    tags=["requisitions"],
)
def list_requisitions_endpoint(
    session: DatabaseSession,
    actor: RequisitionReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> RequisitionPage:
    requisitions, total = list_requisitions(
        session,
        actor=actor,
        offset=offset,
        limit=limit,
        status_filter=status_filter,
    )
    return RequisitionPage(
        items=_requisition_responses(session, requisitions),
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/requisitions/pending-approval",
    response_model=RequisitionPage,
    tags=["procurement approvals"],
)
def list_pending_approval_endpoint(
    session: DatabaseSession,
    actor: RequisitionReviewer,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> RequisitionPage:
    rows, total = list_requisitions(
        session,
        actor=actor,
        offset=offset,
        limit=limit,
        status_filter="Pending Approval",
    )
    return RequisitionPage(
        items=_requisition_responses(session, rows),
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/requisitions/{requisition_id}",
    response_model=RequisitionResponse,
    tags=["requisitions"],
)
def get_requisition_endpoint(
    requisition_id: UUID,
    session: DatabaseSession,
    actor: RequisitionReader,
) -> RequisitionResponse:
    requisition = get_requisition(session, requisition_id=requisition_id, actor=actor)
    return _requisition_response(session, requisition)


@router.post(
    "/requisitions/{requisition_id}/cancel",
    response_model=RequisitionResponse,
    tags=["requisitions"],
)
def cancel_requisition_endpoint(
    requisition_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionCreator,
) -> RequisitionResponse:
    requisition = cancel_requisition(
        session,
        requisition_id=requisition_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.post(
    "/requisitions/{requisition_id}/approve",
    response_model=RequisitionResponse,
    tags=["procurement approvals"],
)
def approve_requisition_endpoint(
    requisition_id: UUID,
    payload: ApprovalDecision,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionReviewer,
) -> RequisitionResponse:
    requisition = decide_requisition(
        session,
        requisition_id=requisition_id,
        actor=actor,
        decision="Approved",
        comments=payload.comments,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.post(
    "/requisitions/{requisition_id}/reject",
    response_model=RequisitionResponse,
    tags=["procurement approvals"],
)
def reject_requisition_endpoint(
    requisition_id: UUID,
    payload: RejectionDecision,
    request: Request,
    session: DatabaseSession,
    actor: RequisitionReviewer,
) -> RequisitionResponse:
    requisition = decide_requisition(
        session,
        requisition_id=requisition_id,
        actor=actor,
        decision="Rejected",
        comments=payload.reason,
        remote_address=_remote_address(request),
    )
    return _requisition_response(session, requisition)


@router.get(
    "/requisitions/{requisition_id}/approvals",
    response_model=list[ApprovalResponse],
    tags=["procurement approvals"],
)
def requisition_approval_history_endpoint(
    requisition_id: UUID,
    session: DatabaseSession,
    actor: RequisitionReader,
) -> list[ApprovalResponse]:
    get_requisition(session, requisition_id=requisition_id, actor=actor)
    records = approval_history(session, requisition_id)
    approver_ids = {record.approver_id for record in records}
    users = {
        user.id: user for user in session.scalars(select(User).where(User.id.in_(approver_ids)))
    }
    if len(users) != len(approver_ids):
        raise RuntimeError("An approval record references a missing user.")
    return [
        ApprovalResponse(
            id=record.id,
            approver_id=record.approver_id,
            approver_username=users[record.approver_id].username,
            approver_display_name=users[record.approver_id].display_name,
            decision=record.decision,
            decided_at=record.decided_at,
            comments=record.comments,
        )
        for record in records
    ]


@router.get(
    "/requisitions/{requisition_id}/history",
    response_model=list[RequisitionHistoryEntry],
    tags=["requisitions"],
)
def requisition_history_endpoint(
    requisition_id: UUID,
    session: DatabaseSession,
    actor: RequisitionReader,
) -> list[RequisitionHistoryEntry]:
    get_requisition(session, requisition_id=requisition_id, actor=actor)
    return [
        RequisitionHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in requisition_history(session, requisition_id)
    ]


@router.post(
    "/goods-received-notes",
    response_model=GoodsReceivedNoteResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["goods receiving"],
)
def create_goods_received_note_endpoint(
    payload: GoodsReceivedNoteCreate,
    request: Request,
    session: DatabaseSession,
    actor: GoodsReceiver,
) -> GoodsReceivedNoteResponse:
    note = create_goods_received_note(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _goods_received_response(session, note)


@router.get(
    "/goods-received-notes",
    response_model=GoodsReceivedNotePage,
    tags=["goods receiving"],
)
def list_goods_received_notes_endpoint(
    session: DatabaseSession,
    actor: GoodsReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> GoodsReceivedNotePage:
    del actor
    statement = select(GoodsReceivedNote)
    if status_filter:
        statement = statement.where(GoodsReceivedNote.status == status_filter)
    total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
    notes = [
        _goods_received_response(session, note)
        for note in session.scalars(
            statement.order_by(GoodsReceivedNote.received_at.desc()).offset(offset).limit(limit)
        )
    ]
    return GoodsReceivedNotePage(items=notes, offset=offset, limit=limit, total=total)


@router.get(
    "/goods-received-notes/{note_id}",
    response_model=GoodsReceivedNoteResponse,
    tags=["goods receiving"],
)
def get_goods_received_note_endpoint(
    note_id: UUID,
    session: DatabaseSession,
    actor: GoodsReader,
) -> GoodsReceivedNoteResponse:
    del actor
    note = session.get(GoodsReceivedNote, note_id)
    if note is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "GOODS_RECEIVED_NOTE_NOT_FOUND", "message": "The note was not found."},
        )
    return _goods_received_response(session, note)


@router.post(
    "/goods-received-notes/{note_id}/confirm",
    response_model=GoodsReceivedNoteResponse,
    tags=["goods receiving"],
)
def confirm_goods_received_note_endpoint(
    note_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: GoodsReceiver,
) -> GoodsReceivedNoteResponse:
    note = post_goods_received_note(
        session,
        note_id=note_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _goods_received_response(session, note)


@router.get(
    "/stock-issues/awaiting-issue",
    response_model=RequisitionPage,
    tags=["stock issuing"],
)
def list_awaiting_issue_endpoint(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_permission("requisitions:read_approved")),
    ],
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> RequisitionPage:
    del actor
    statement = select(Requisition).where(Requisition.status.in_(("Approved", "Partially Issued")))
    total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = list(
        session.scalars(statement.order_by(Requisition.requested_at).offset(offset).limit(limit))
    )
    return RequisitionPage(
        items=_requisition_responses(session, rows),
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/stock-issues/available-stock",
    response_model=AvailableStockResponse,
    tags=["stock issuing"],
)
def available_stock_endpoint(
    session: DatabaseSession,
    actor: StoresIssuer,
    item_id: UUID,
    store_id: UUID,
    bin_location_id: UUID | None = None,
) -> AvailableStockResponse:
    del actor
    return AvailableStockResponse(
        item_id=item_id,
        store_id=store_id,
        bin_location_id=bin_location_id,
        quantity_available=available_stock(
            session,
            item_id=item_id,
            store_id=store_id,
            bin_location_id=bin_location_id,
        ),
    )


@router.post(
    "/stock-issues",
    response_model=StockIssueResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["stock issuing"],
)
def create_stock_issue_endpoint(
    payload: StockIssueCreate,
    request: Request,
    session: DatabaseSession,
    actor: StoresIssuer,
) -> StockIssueResponse:
    issue = create_stock_issue(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stock_issue_response(session, issue)


@router.get(
    "/stock-issues",
    response_model=StockIssuePage,
    tags=["stock issuing"],
)
def list_stock_issues_endpoint(
    session: DatabaseSession,
    actor: StoresIssuer,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    requisition_id: UUID | None = None,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> StockIssuePage:
    del actor
    statement = select(StockIssue)
    if requisition_id is not None:
        statement = statement.where(StockIssue.requisition_id == requisition_id)
    if status_filter:
        statement = statement.where(StockIssue.status == status_filter)
    total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = list(
        session.scalars(statement.order_by(StockIssue.issued_at.desc()).offset(offset).limit(limit))
    )
    return StockIssuePage(
        items=[_stock_issue_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/stock-issues/{issue_id}",
    response_model=StockIssueResponse,
    tags=["stock issuing"],
)
def get_stock_issue_endpoint(
    issue_id: UUID,
    session: DatabaseSession,
    actor: StoresIssuer,
) -> StockIssueResponse:
    del actor
    issue = session.get(StockIssue, issue_id)
    if issue is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "STOCK_ISSUE_NOT_FOUND", "message": "The stock issue was not found."},
        )
    return _stock_issue_response(session, issue)


@router.post(
    "/stock-issues/{issue_id}/confirm",
    response_model=StockIssueResponse,
    tags=["stock issuing"],
)
def confirm_stock_issue_endpoint(
    issue_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: StoresIssuer,
) -> StockIssueResponse:
    issue = post_stock_issue(
        session,
        issue_id=issue_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stock_issue_response(session, issue)
