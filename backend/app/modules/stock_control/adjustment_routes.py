from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.identity.models import User
from app.modules.stock_control.adjustment_service import (
    approve_adjustment,
    create_adjustment,
    get_adjustment,
    list_adjustments,
    post_adjustment,
)
from app.modules.stock_control.models import StockAdjustment
from app.modules.stock_control.schemas import (
    StockAdjustmentCreate,
    StockAdjustmentDecision,
    StockAdjustmentPage,
    StockAdjustmentResponse,
)

router = APIRouter(prefix="/stock-adjustments", tags=["stock adjustments"])
DatabaseSession = Annotated[Session, Depends(get_db)]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]
AdjustmentManager = Annotated[
    AuthenticatedUser,
    Depends(require_permission("stock_adjustments:manage")),
]
AdjustmentReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "stock_adjustments:manage",
            "stock_adjustments:approve",
        )
    ),
]
AdjustmentApprover = Annotated[
    AuthenticatedUser,
    Depends(require_permission("stock_adjustments:approve")),
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _response(session: Session, adjustment: StockAdjustment) -> StockAdjustmentResponse:
    preparer = session.get(User, adjustment.created_by_id)
    if preparer is None:
        raise RuntimeError("A stock adjustment references a missing preparer.")
    approver = (
        session.get(User, adjustment.approved_by_id)
        if adjustment.approved_by_id is not None
        else None
    )
    return StockAdjustmentResponse(
        id=adjustment.id,
        reference=f"ADJ-{adjustment.id.hex[:12].upper()}",
        item_id=adjustment.item_id,
        store_id=adjustment.store_id,
        bin_location_id=adjustment.bin_location_id,
        previous_balance=adjustment.previous_balance,
        proposed_balance=adjustment.proposed_balance,
        quantity_delta=adjustment.quantity_delta,
        reason=adjustment.reason,
        status=adjustment.status,
        prepared_by_id=adjustment.created_by_id,
        prepared_by_display_name=preparer.display_name,
        approved_by_id=adjustment.approved_by_id,
        approved_by_display_name=approver.display_name if approver is not None else None,
        approved_at=adjustment.approved_at,
        approval_comments=adjustment.approval_comments,
        posted_at=adjustment.posted_at,
        notes=adjustment.notes,
        supporting_document=adjustment.supporting_document,
        created_at=adjustment.created_at,
    )


@router.post(
    "",
    response_model=StockAdjustmentResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
)
def create_adjustment_endpoint(
    payload: StockAdjustmentCreate,
    request: Request,
    session: DatabaseSession,
    actor: AdjustmentManager,
) -> StockAdjustmentResponse:
    return _response(
        session,
        create_adjustment(
            session,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.get(
    "",
    response_model=StockAdjustmentPage,
    responses={403: {"model": ErrorResponse}},
)
def list_adjustments_endpoint(
    session: DatabaseSession,
    actor: AdjustmentReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
    item_id: UUID | None = None,
    store_id: UUID | None = None,
) -> StockAdjustmentPage:
    del actor
    rows, total = list_adjustments(
        session,
        status_filter=status_filter,
        item_id=item_id,
        store_id=store_id,
        offset=offset,
        limit=limit,
    )
    return StockAdjustmentPage(
        items=[_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/pending-approval",
    response_model=StockAdjustmentPage,
    responses={403: {"model": ErrorResponse}},
)
def list_pending_adjustments_endpoint(
    session: DatabaseSession,
    actor: AdjustmentApprover,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> StockAdjustmentPage:
    del actor
    rows, total = list_adjustments(
        session,
        status_filter="Pending Approval",
        item_id=None,
        store_id=None,
        offset=offset,
        limit=limit,
    )
    return StockAdjustmentPage(
        items=[_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/{adjustment_id}",
    response_model=StockAdjustmentResponse,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
)
def get_adjustment_endpoint(
    adjustment_id: UUID,
    session: DatabaseSession,
    actor: AdjustmentReader,
) -> StockAdjustmentResponse:
    del actor
    return _response(session, get_adjustment(session, adjustment_id))


@router.post(
    "/{adjustment_id}/approve",
    response_model=StockAdjustmentResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def approve_adjustment_endpoint(
    adjustment_id: UUID,
    payload: StockAdjustmentDecision,
    request: Request,
    session: DatabaseSession,
    actor: AdjustmentApprover,
) -> StockAdjustmentResponse:
    return _response(
        session,
        approve_adjustment(
            session,
            adjustment_id=adjustment_id,
            payload=payload,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )


@router.post(
    "/{adjustment_id}/post",
    response_model=StockAdjustmentResponse,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
)
def post_adjustment_endpoint(
    adjustment_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: AdjustmentManager,
) -> StockAdjustmentResponse:
    return _response(
        session,
        post_adjustment(
            session,
            adjustment_id=adjustment_id,
            actor=actor,
            remote_address=_remote_address(request),
        ),
    )
