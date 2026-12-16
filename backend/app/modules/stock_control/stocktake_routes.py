from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.identity.models import User
from app.modules.inventory.models import Category, Store
from app.modules.stock_control.models import Stocktake, StocktakeCount
from app.modules.stock_control.schemas import (
    PhysicalCountInput,
    StocktakeAssignments,
    StocktakeBlindCount,
    StocktakeCountPage,
    StocktakeCreate,
    StocktakeHistoryEntry,
    StocktakePage,
    StocktakeResponse,
    StocktakeVerificationCount,
    StocktakeVerificationPage,
    VerificationCountInput,
)
from app.modules.stock_control.stocktake_service import (
    assign_stocktake_counters,
    close_stocktake,
    create_stocktake,
    get_stocktake,
    get_stocktake_count_details,
    list_blind_counts,
    list_stocktakes,
    list_verification_counts,
    record_physical_count,
    record_verification_count,
    start_stocktake,
    stocktake_categories,
    stocktake_counters,
    stocktake_history,
)

router = APIRouter()
DatabaseSession = Annotated[Session, Depends(get_db)]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]
StocktakeManager = Annotated[
    AuthenticatedUser,
    Depends(require_permission("stocktakes:manage")),
]
StocktakeReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("stocktakes:manage", "stocktakes:verify")),
]
StocktakeVerifier = Annotated[
    AuthenticatedUser,
    Depends(require_permission("stocktakes:verify")),
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _stocktake_response(session: Session, stocktake: Stocktake) -> StocktakeResponse:
    store = session.get(Store, stocktake.store_id)
    if store is None:
        raise RuntimeError("A stocktake references a missing store.")
    category_ids = stocktake_categories(session, stocktake.id)
    categories = {
        category.id: category.name
        for category in session.scalars(select(Category).where(Category.id.in_(category_ids)))
    }
    counter_ids = stocktake_counters(session, stocktake.id)
    counters = {
        user.id: user.display_name
        for user in session.scalars(select(User).where(User.id.in_(counter_ids)))
    }
    creator = session.get(User, stocktake.created_by_id) if stocktake.created_by_id else None
    counts = session.execute(
        select(
            func.count(StocktakeCount.id),
            func.count(StocktakeCount.quantity_counted),
            func.count(StocktakeCount.quantity_verified),
        ).where(StocktakeCount.stocktake_id == stocktake.id)
    ).one()
    return StocktakeResponse(
        id=stocktake.id,
        reference=stocktake.reference,
        store_id=stocktake.store_id,
        store_name=store.name,
        status=stocktake.status,
        category_ids=category_ids,
        category_names=[categories[category_id] for category_id in category_ids],
        counter_ids=counter_ids,
        counter_names=[counters[counter_id] for counter_id in counter_ids],
        started_at=stocktake.started_at,
        completed_at=stocktake.completed_at,
        notes=stocktake.notes,
        created_by_id=stocktake.created_by_id,
        created_by_display_name=creator.display_name if creator is not None else None,
        created_at=stocktake.created_at,
        count_total=counts[0],
        first_counted_total=counts[1],
        verification_counted_total=counts[2],
    )


@router.post(
    "/stocktakes",
    response_model=StocktakeResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    tags=["stocktakes"],
)
def create_stocktake_endpoint(
    payload: StocktakeCreate,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeManager,
) -> StocktakeResponse:
    stocktake = create_stocktake(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stocktake_response(session, stocktake)


@router.get(
    "/stocktakes",
    response_model=StocktakePage,
    tags=["stocktakes"],
)
def list_stocktakes_endpoint(
    session: DatabaseSession,
    actor: StocktakeReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    store_id: UUID | None = None,
    status_filter: Annotated[str | None, Query(alias="status", max_length=32)] = None,
) -> StocktakePage:
    del actor
    rows, total = list_stocktakes(
        session,
        store_id=store_id,
        status_filter=status_filter,
        offset=offset,
        limit=limit,
    )
    return StocktakePage(
        items=[_stocktake_response(session, row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/stocktakes/{stocktake_id}",
    response_model=StocktakeResponse,
    tags=["stocktakes"],
)
def get_stocktake_endpoint(
    stocktake_id: UUID,
    session: DatabaseSession,
    actor: StocktakeReader,
) -> StocktakeResponse:
    del actor
    return _stocktake_response(session, get_stocktake(session, stocktake_id))


@router.post(
    "/stocktakes/{stocktake_id}/start",
    response_model=StocktakeResponse,
    tags=["stocktakes"],
)
def start_stocktake_endpoint(
    stocktake_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeManager,
) -> StocktakeResponse:
    stocktake = start_stocktake(
        session,
        stocktake_id=stocktake_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stocktake_response(session, stocktake)


@router.put(
    "/stocktakes/{stocktake_id}/assignments",
    response_model=StocktakeResponse,
    tags=["stocktakes"],
)
def assign_stocktake_counters_endpoint(
    stocktake_id: UUID,
    payload: StocktakeAssignments,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeManager,
) -> StocktakeResponse:
    stocktake = assign_stocktake_counters(
        session,
        stocktake_id=stocktake_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stocktake_response(session, stocktake)


@router.get(
    "/stocktakes/{stocktake_id}/blind-counts",
    response_model=StocktakeCountPage,
    tags=["stocktakes"],
)
def list_blind_counts_endpoint(
    stocktake_id: UUID,
    session: DatabaseSession,
    actor: StocktakeManager,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    category_id: UUID | None = None,
    counter_id: UUID | None = None,
) -> StocktakeCountPage:
    del actor
    stocktake = get_stocktake(session, stocktake_id)
    rows, total = list_blind_counts(
        session,
        stocktake_id=stocktake.id,
        category_id=category_id,
        counter_id=counter_id,
        offset=offset,
        limit=limit,
    )
    return StocktakeCountPage(
        items=[
            StocktakeBlindCount(
                count_id=count.id,
                item_id=item.id,
                part_number=item.part_number,
                description=item.description or item.name,
                category_id=category.id if category is not None else None,
                category=category.name if category is not None else None,
                bin_location_id=location.id if location is not None else None,
                bin_location=location.code if location is not None else None,
                physical_quantity=count.quantity_counted,
                counter_id=count.assigned_counter_id,
                counter=counter.display_name if counter is not None else None,
                count_date=count.counted_at or stocktake.started_at,
                remarks=count.notes,
            )
            for count, item, category, location, counter in rows
        ],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.put(
    "/stocktakes/{stocktake_id}/counts/{count_id}",
    response_model=StocktakeBlindCount,
    tags=["stocktakes"],
)
def record_physical_count_endpoint(
    stocktake_id: UUID,
    count_id: UUID,
    payload: PhysicalCountInput,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeManager,
) -> StocktakeBlindCount:
    count = record_physical_count(
        session,
        stocktake_id=stocktake_id,
        count_id=count_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    _, item, category, location, counter = get_stocktake_count_details(
        session,
        stocktake_id=stocktake_id,
        count_id=count.id,
    )
    stocktake = get_stocktake(session, stocktake_id)
    return StocktakeBlindCount(
        count_id=count.id,
        item_id=item.id,
        part_number=item.part_number,
        description=item.description or item.name,
        category_id=category.id if category is not None else None,
        category=category.name if category is not None else None,
        bin_location_id=location.id if location is not None else None,
        bin_location=location.code if location is not None else None,
        physical_quantity=count.quantity_counted,
        counter_id=count.assigned_counter_id,
        counter=counter.display_name if counter is not None else None,
        count_date=count.counted_at or stocktake.started_at,
        remarks=count.notes,
    )


@router.get(
    "/stocktakes/{stocktake_id}/verification-counts",
    response_model=StocktakeVerificationPage,
    tags=["stocktakes"],
)
def list_verification_counts_endpoint(
    stocktake_id: UUID,
    session: DatabaseSession,
    actor: StocktakeVerifier,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    category_id: UUID | None = None,
) -> StocktakeVerificationPage:
    del actor
    rows, total = list_verification_counts(
        session,
        stocktake_id=stocktake_id,
        category_id=category_id,
        offset=offset,
        limit=limit,
    )
    return StocktakeVerificationPage(
        items=[
            StocktakeVerificationCount(
                count_id=count.id,
                item_id=item.id,
                part_number=item.part_number,
                description=item.description or item.name,
                category_id=category.id if category is not None else None,
                category=category.name if category is not None else None,
                bin_location_id=location.id if location is not None else None,
                bin_location=location.code if location is not None else None,
                system_quantity=count.quantity_expected,
                first_count_quantity=count.quantity_counted,
                physical_quantity=count.quantity_verified,
                variance=(
                    count.quantity_verified - count.quantity_expected
                    if count.quantity_verified is not None
                    else None
                ),
                verified_by_id=count.verified_by_id,
                verified_by_display_name=(
                    session.get(User, count.verified_by_id).display_name
                    if count.verified_by_id is not None
                    and session.get(User, count.verified_by_id) is not None
                    else None
                ),
                verified_at=count.verified_at,
                remarks=count.verification_notes,
            )
            for count, item, category, location, _counter in rows
        ],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.put(
    "/stocktakes/{stocktake_id}/verification-counts/{count_id}",
    response_model=StocktakeVerificationCount,
    tags=["stocktakes"],
)
def record_verification_count_endpoint(
    stocktake_id: UUID,
    count_id: UUID,
    payload: VerificationCountInput,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeVerifier,
) -> StocktakeVerificationCount:
    count = record_verification_count(
        session,
        stocktake_id=stocktake_id,
        count_id=count_id,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )
    _, item, category, location, _counter = get_stocktake_count_details(
        session,
        stocktake_id=stocktake_id,
        count_id=count.id,
    )
    return StocktakeVerificationCount(
        count_id=count.id,
        item_id=item.id,
        part_number=item.part_number,
        description=item.description or item.name,
        category_id=category.id if category is not None else None,
        category=category.name if category is not None else None,
        bin_location_id=location.id if location is not None else None,
        bin_location=location.code if location is not None else None,
        system_quantity=count.quantity_expected,
        first_count_quantity=count.quantity_counted,
        physical_quantity=count.quantity_verified,
        variance=count.quantity_verified - count.quantity_expected,
        verified_by_id=count.verified_by_id,
        verified_by_display_name=(
            session.get(User, count.verified_by_id).display_name
            if count.verified_by_id is not None
            and session.get(User, count.verified_by_id) is not None
            else None
        ),
        verified_at=count.verified_at,
        remarks=count.verification_notes,
    )


@router.post(
    "/stocktakes/{stocktake_id}/close",
    response_model=StocktakeResponse,
    tags=["stocktakes"],
)
def close_stocktake_endpoint(
    stocktake_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: StocktakeManager,
) -> StocktakeResponse:
    stocktake = close_stocktake(
        session,
        stocktake_id=stocktake_id,
        actor=actor,
        remote_address=_remote_address(request),
    )
    return _stocktake_response(session, stocktake)


@router.get(
    "/stocktakes/{stocktake_id}/history",
    response_model=list[StocktakeHistoryEntry],
    tags=["stocktakes"],
)
def stocktake_history_endpoint(
    stocktake_id: UUID,
    session: DatabaseSession,
    actor: StocktakeReader,
) -> list[StocktakeHistoryEntry]:
    del actor
    get_stocktake(session, stocktake_id)
    return [
        StocktakeHistoryEntry(
            id=row.id,
            action=row.action,
            actor_id=row.actor_id,
            actor_display_name=(
                session.get(User, row.actor_id).display_name
                if row.actor_id is not None and session.get(User, row.actor_id) is not None
                else None
            ),
            created_at=row.created_at,
            before_data=row.before_data,
            after_data=row.after_data,
        )
        for row in stocktake_history(session, stocktake_id)
    ]
