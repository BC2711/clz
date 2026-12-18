from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import AwareDatetime
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.inventory.models import BinLocation, Category, Item, Store, Unit
from app.modules.inventory.replenishment_service import (
    generate_replenishment_report,
    get_reorder_formula,
    set_reorder_formula,
)
from app.modules.inventory.schemas import (
    BinLocationCreate,
    BinLocationResponse,
    BinLocationUpdate,
    CategoryCreate,
    CategoryResponse,
    CategoryUpdate,
    InventoryConventions,
    ItemCreate,
    ItemListEntry,
    ItemListResponse,
    ItemResponse,
    ItemUpdate,
    ReorderFormula,
    ReplenishmentReport,
    StockBalanceResponse,
    StockStatus,
    StockTransactionResponse,
    StockTransactionType,
    StoreCreate,
    StoreResponse,
    StoreUpdate,
    UnitCreate,
    UnitResponse,
    UnitUpdate,
)
from app.modules.inventory.service import (
    create_bin_location,
    create_category,
    create_item,
    create_store,
    create_unit,
    deactivate_record,
    get_conventions,
    get_item,
    list_items,
    list_stock_balances,
    list_stock_transactions,
    update_bin_location,
    update_category,
    update_conventions,
    update_item,
    update_store,
    update_unit,
)

router = APIRouter(prefix="/inventory")
DatabaseSession = Annotated[Session, Depends(get_db)]
ManageInventory = Annotated[AuthenticatedUser, Depends(require_permission("inventory:manage"))]
CatalogReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("inventory:read", "inventory:search")),
]
ItemReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission("inventory:read", "inventory:search", "purchase_requests:manage")
    ),
]
StockReader = Annotated[AuthenticatedUser, Depends(require_permission("inventory:read"))]
LowStockReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("inventory:read", "low_stock:read")),
]
ReorderFormulaReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("inventory:read", "low_stock:read", "settings:manage")),
]
ConventionReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "inventory:read",
            "inventory:search",
            "settings:manage",
        )
    ),
]
SettingsAdministrator = Annotated[AuthenticatedUser, Depends(require_permission("settings:manage"))]
PageOffset = Annotated[int, Query(ge=0)]
PageLimit = Annotated[int, Query(ge=1, le=200)]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _item_list_entry(item: Item, quantity: Decimal, stock_status: StockStatus) -> ItemListEntry:
    return ItemListEntry(
        id=item.id,
        part_number=item.part_number,
        name=item.name,
        description=item.description,
        category_id=item.category_id,
        unit_id=item.unit_id,
        minimum_stock_level=item.minimum_stock_level,
        maximum_stock_level=item.maximum_stock_level,
        expiry_date=item.expiry_date,
        supplier_id=item.supplier_id,
        is_active=item.is_active,
        created_at=item.created_at,
        updated_at=item.updated_at,
        quantity_on_hand=quantity,
        stock_status=stock_status,
    )


def _balance_response(balance, item, store, bin_location) -> StockBalanceResponse:
    quantity = balance.quantity_on_hand
    if quantity <= 0:
        stock_status = StockStatus.OUT_OF_STOCK
    elif quantity <= item.minimum_stock_level:
        stock_status = StockStatus.LOW_STOCK
    else:
        stock_status = StockStatus.IN_STOCK
    return StockBalanceResponse(
        item_id=item.id,
        item_part_number=item.part_number,
        item_name=item.name,
        minimum_stock_level=item.minimum_stock_level,
        store_id=store.id,
        store_code=store.code,
        bin_location_id=bin_location.id if bin_location else None,
        bin_location_code=bin_location.code if bin_location else None,
        quantity_on_hand=quantity,
        stock_status=stock_status,
        updated_at=balance.updated_at,
    )


def _movement_response(transaction, item, store, bin_location) -> StockTransactionResponse:
    quantity_in = max(transaction.quantity_delta, Decimal("0"))
    quantity_out = max(-transaction.quantity_delta, Decimal("0"))
    return StockTransactionResponse(
        id=transaction.id,
        item_id=item.id,
        item_part_number=item.part_number,
        store_id=store.id,
        store_code=store.code,
        bin_location_id=bin_location.id if bin_location else None,
        bin_location_code=bin_location.code if bin_location else None,
        transaction_type=transaction.movement_type,
        quantity_in=quantity_in,
        quantity_out=quantity_out,
        previous_balance=transaction.previous_balance,
        new_balance=transaction.new_balance,
        reference_number=transaction.reference_number,
        responsible_user_id=transaction.created_by_id,
        transaction_at=transaction.created_at,
        remarks=transaction.note,
    )


@router.post(
    "/items",
    response_model=ItemResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        409: {"model": ErrorResponse, "description": "Part number already exists."},
        422: {"model": ErrorResponse, "description": "Inventory data is invalid."},
    },
    name="create-item",
)
def register_item(
    payload: ItemCreate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Item:
    return create_item(
        session,
        values=payload.model_dump(),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get(
    "/items",
    response_model=ItemListResponse,
    name="list-items",
)
def get_items(
    session: DatabaseSession,
    actor: ItemReader,
    search: str | None = Query(default=None, max_length=200),
    category_id: UUID | None = None,
    store_id: UUID | None = None,
    stock_status: StockStatus | None = None,
    include_inactive: bool = False,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
    sort_by: Literal[
        "part_number",
        "name",
        "quantity_on_hand",
        "minimum_stock_level",
        "maximum_stock_level",
        "expiry_date",
        "stock_status",
    ] = "part_number",
    sort_order: Literal["asc", "desc"] = "asc",
) -> ItemListResponse:
    search_term = search.strip() if search is not None else None
    if not actor.has_permission("inventory:read") and not search_term:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SEARCH_TERM_REQUIRED",
                "message": "A search term is required for inventory search access.",
            },
        )
    rows, total = list_items(
        session,
        search=search_term,
        category_id=category_id,
        store_id=store_id,
        stock_status=stock_status,
        active_only=not include_inactive,
        offset=offset,
        limit=limit,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    return ItemListResponse(
        items=[
            _item_list_entry(item, quantity, status_value) for item, quantity, status_value in rows
        ],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/items/{item_id}",
    response_model=ItemResponse,
    responses={404: {"model": ErrorResponse, "description": "Item was not found."}},
    name="get-item",
)
def get_item_details(
    item_id: UUID,
    session: DatabaseSession,
    _: ItemReader,
) -> Item:
    return get_item(session, item_id)


@router.patch(
    "/items/{item_id}",
    response_model=ItemResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        404: {"model": ErrorResponse, "description": "Item was not found."},
        409: {"model": ErrorResponse, "description": "Item conflicts with existing data."},
        422: {"model": ErrorResponse, "description": "Inventory data is invalid."},
    },
    name="update-item",
)
def edit_item(
    item_id: UUID,
    payload: ItemUpdate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Item:
    return update_item(
        session,
        item_id=item_id,
        values=payload.model_dump(exclude_unset=True),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.delete(
    "/items/{item_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        404: {"model": ErrorResponse, "description": "Item was not found."},
    },
    name="deactivate-item",
)
def deactivate_item(
    item_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> None:
    deactivate_record(
        session,
        model=Item,
        entity_id=item_id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        entity_type="item",
    )


@router.get(
    "/items/{item_id}/movements",
    response_model=list[StockTransactionResponse],
    name="item-movement-history",
)
def get_item_movement_history(
    item_id: UUID,
    session: DatabaseSession,
    _: StockReader,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[StockTransactionResponse]:
    get_item(session, item_id)
    rows, _ = list_stock_transactions(
        session,
        item_id=item_id,
        store_id=None,
        bin_location_id=None,
        transaction_type=None,
        from_time=None,
        to_time=None,
        offset=offset,
        limit=limit,
    )
    return [_movement_response(*row) for row in rows]


@router.post(
    "/categories",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    name="create-category",
)
def register_category(
    payload: CategoryCreate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Category:
    return create_category(
        session,
        values=payload.model_dump(),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get("/categories", response_model=list[CategoryResponse], name="list-categories")
def get_categories(
    session: DatabaseSession,
    _: CatalogReader,
    include_inactive: bool = False,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[Category]:
    query = select(Category)
    if not include_inactive:
        query = query.where(Category.is_active.is_(True))
    return list(session.scalars(query.order_by(Category.code).offset(offset).limit(limit)))


@router.get(
    "/categories/{category_id}",
    response_model=CategoryResponse,
    name="get-category",
)
def get_category(
    category_id: UUID,
    session: DatabaseSession,
    _: CatalogReader,
) -> Category:
    category = session.get(Category, category_id)
    if category is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "CATEGORY_NOT_FOUND", "message": "The category was not found."},
        )
    return category


@router.patch("/categories/{category_id}", response_model=CategoryResponse, name="update-category")
def edit_category(
    category_id: UUID,
    payload: CategoryUpdate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Category:
    return update_category(
        session,
        entity_id=category_id,
        values=payload.model_dump(exclude_unset=True),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    name="deactivate-category",
)
def deactivate_category(
    category_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> None:
    deactivate_record(
        session,
        model=Category,
        entity_id=category_id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        entity_type="category",
    )


@router.post(
    "/units",
    response_model=UnitResponse,
    status_code=status.HTTP_201_CREATED,
    name="create-unit",
)
def register_unit(
    payload: UnitCreate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Unit:
    return create_unit(
        session,
        values=payload.model_dump(),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get("/units", response_model=list[UnitResponse], name="list-units")
def get_units(
    session: DatabaseSession,
    _: CatalogReader,
    include_inactive: bool = False,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[Unit]:
    query = select(Unit)
    if not include_inactive:
        query = query.where(Unit.is_active.is_(True))
    return list(session.scalars(query.order_by(Unit.code).offset(offset).limit(limit)))


@router.get("/units/{unit_id}", response_model=UnitResponse, name="get-unit")
def get_unit(unit_id: UUID, session: DatabaseSession, _: CatalogReader) -> Unit:
    unit = session.get(Unit, unit_id)
    if unit is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "UNIT_NOT_FOUND", "message": "The unit was not found."},
        )
    return unit


@router.patch("/units/{unit_id}", response_model=UnitResponse, name="update-unit")
def edit_unit(
    unit_id: UUID,
    payload: UnitUpdate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Unit:
    return update_unit(
        session,
        entity_id=unit_id,
        values=payload.model_dump(exclude_unset=True),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.delete("/units/{unit_id}", status_code=status.HTTP_204_NO_CONTENT, name="deactivate-unit")
def deactivate_unit(
    unit_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> None:
    deactivate_record(
        session,
        model=Unit,
        entity_id=unit_id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        entity_type="unit",
    )


@router.post(
    "/stores",
    response_model=StoreResponse,
    status_code=status.HTTP_201_CREATED,
    name="create-store",
)
def register_store(
    payload: StoreCreate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Store:
    return create_store(
        session,
        values=payload.model_dump(),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get("/stores", response_model=list[StoreResponse], name="list-stores")
def get_stores(
    session: DatabaseSession,
    _: CatalogReader,
    include_inactive: bool = False,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[Store]:
    query = select(Store)
    if not include_inactive:
        query = query.where(Store.is_active.is_(True))
    return list(session.scalars(query.order_by(Store.code).offset(offset).limit(limit)))


@router.get("/stores/{store_id}", response_model=StoreResponse, name="get-store")
def get_store(store_id: UUID, session: DatabaseSession, _: CatalogReader) -> Store:
    store = session.get(Store, store_id)
    if store is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "STORE_NOT_FOUND", "message": "The store was not found."},
        )
    return store


@router.patch("/stores/{store_id}", response_model=StoreResponse, name="update-store")
def edit_store(
    store_id: UUID,
    payload: StoreUpdate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> Store:
    return update_store(
        session,
        entity_id=store_id,
        values=payload.model_dump(exclude_unset=True),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.delete(
    "/stores/{store_id}", status_code=status.HTTP_204_NO_CONTENT, name="deactivate-store"
)
def deactivate_store(
    store_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> None:
    deactivate_record(
        session,
        model=Store,
        entity_id=store_id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        entity_type="store",
    )


@router.post(
    "/stores/{store_id}/bin-locations",
    response_model=BinLocationResponse,
    status_code=status.HTTP_201_CREATED,
    name="create-bin-location",
)
def register_bin_location(
    store_id: UUID,
    payload: BinLocationCreate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> BinLocation:
    return create_bin_location(
        session,
        store_id=store_id,
        values=payload.model_dump(),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get(
    "/stores/{store_id}/bin-locations",
    response_model=list[BinLocationResponse],
    name="list-bin-locations",
)
def get_bin_locations(
    store_id: UUID,
    session: DatabaseSession,
    _: CatalogReader,
    include_inactive: bool = False,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[BinLocation]:
    if session.get(Store, store_id) is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "STORE_NOT_FOUND", "message": "The store was not found."},
        )
    query = select(BinLocation).where(BinLocation.store_id == store_id)
    if not include_inactive:
        query = query.where(BinLocation.is_active.is_(True))
    return list(session.scalars(query.order_by(BinLocation.code).offset(offset).limit(limit)))


@router.get(
    "/bin-locations/{bin_location_id}",
    response_model=BinLocationResponse,
    name="get-bin-location",
)
def get_bin_location(
    bin_location_id: UUID,
    session: DatabaseSession,
    _: CatalogReader,
) -> BinLocation:
    location = session.get(BinLocation, bin_location_id)
    if location is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "BIN_LOCATION_NOT_FOUND", "message": "The bin location was not found."},
        )
    return location


@router.patch(
    "/bin-locations/{bin_location_id}",
    response_model=BinLocationResponse,
    name="update-bin-location",
)
def edit_bin_location(
    bin_location_id: UUID,
    payload: BinLocationUpdate,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> BinLocation:
    return update_bin_location(
        session,
        entity_id=bin_location_id,
        values=payload.model_dump(exclude_unset=True),
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.delete(
    "/bin-locations/{bin_location_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    name="deactivate-bin-location",
)
def deactivate_bin_location(
    bin_location_id: UUID,
    request: Request,
    session: DatabaseSession,
    actor: ManageInventory,
) -> None:
    deactivate_record(
        session,
        model=BinLocation,
        entity_id=bin_location_id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        entity_type="bin_location",
    )


@router.get(
    "/stock-balances",
    response_model=list[StockBalanceResponse],
    name="list-stock-balances",
)
def get_stock_balances(
    session: DatabaseSession,
    _: StockReader,
    item_id: UUID | None = None,
    store_id: UUID | None = None,
    bin_location_id: UUID | None = None,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[StockBalanceResponse]:
    rows, _ = list_stock_balances(
        session,
        item_id=item_id,
        store_id=store_id,
        bin_location_id=bin_location_id,
        offset=offset,
        limit=limit,
    )
    return [_balance_response(*row) for row in rows]


@router.get(
    "/stock-balances/low-stock",
    response_model=ItemListResponse,
    name="list-low-stock-items",
)
def get_low_stock_items(
    session: DatabaseSession,
    _: LowStockReader,
    store_id: UUID | None = None,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> ItemListResponse:
    rows, total = list_items(
        session,
        search=None,
        category_id=None,
        store_id=store_id,
        stock_status=StockStatus.LOW_STOCK,
        active_only=True,
        offset=offset,
        limit=limit,
    )
    return ItemListResponse(
        items=[
            _item_list_entry(item, quantity, stock_status) for item, quantity, stock_status in rows
        ],
        offset=offset,
        limit=limit,
        total=total,
    )


@router.get(
    "/reorder-formula",
    response_model=ReorderFormula,
    name="get-reorder-formula",
)
def read_reorder_formula(
    session: DatabaseSession,
    _: ReorderFormulaReader,
) -> ReorderFormula:
    return get_reorder_formula(session)


@router.put(
    "/reorder-formula",
    response_model=ReorderFormula,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        422: {"model": ErrorResponse, "description": "Invalid formula."},
    },
    name="update-reorder-formula",
)
def save_reorder_formula(
    payload: ReorderFormula,
    request: Request,
    session: DatabaseSession,
    actor: SettingsAdministrator,
) -> ReorderFormula:
    return set_reorder_formula(
        session,
        payload=payload,
        actor=actor,
        remote_address=_remote_address(request),
    )


@router.get(
    "/replenishment",
    response_model=ReplenishmentReport,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        409: {"model": ErrorResponse, "description": "Reorder formula is missing or invalid."},
    },
    name="generate-replenishment-report",
)
def get_replenishment_report(
    session: DatabaseSession,
    actor: LowStockReader,
    request: Request,
    search: str | None = Query(default=None, max_length=300),
    category_id: UUID | None = None,
    store_id: UUID | None = None,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> ReplenishmentReport:
    return generate_replenishment_report(
        session,
        actor=actor,
        remote_address=_remote_address(request),
        search=search,
        category_id=category_id,
        store_id=store_id,
        offset=offset,
        limit=limit,
    )


@router.get(
    "/stock-transactions",
    response_model=list[StockTransactionResponse],
    name="list-stock-transactions",
)
def get_stock_transactions(
    session: DatabaseSession,
    _: StockReader,
    item_id: UUID | None = None,
    store_id: UUID | None = None,
    bin_location_id: UUID | None = None,
    transaction_type: StockTransactionType | None = None,
    from_time: AwareDatetime | None = None,
    to_time: AwareDatetime | None = None,
    offset: PageOffset = 0,
    limit: PageLimit = 50,
) -> list[StockTransactionResponse]:
    if from_time is not None and to_time is not None and from_time > to_time:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "INVALID_TIME_RANGE",
                "message": "from_time must be earlier than or equal to to_time.",
            },
        )
    rows, _ = list_stock_transactions(
        session,
        item_id=item_id,
        store_id=store_id,
        bin_location_id=bin_location_id,
        transaction_type=transaction_type,
        from_time=from_time,
        to_time=to_time,
        offset=offset,
        limit=limit,
    )
    return [_movement_response(*row) for row in rows]


@router.get(
    "/conventions",
    response_model=InventoryConventions,
    name="get-inventory-conventions",
)
def read_inventory_conventions(
    session: DatabaseSession,
    _: ConventionReader,
) -> InventoryConventions:
    return InventoryConventions(**get_conventions(session))


@router.put(
    "/conventions",
    response_model=InventoryConventions,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        422: {"model": ErrorResponse, "description": "Invalid regular expression."},
    },
    name="update-inventory-conventions",
)
def save_inventory_conventions(
    payload: InventoryConventions,
    request: Request,
    session: DatabaseSession,
    actor: SettingsAdministrator,
) -> InventoryConventions:
    return InventoryConventions(
        **update_conventions(
            session,
            values=payload.model_dump(),
            actor_id=actor.id,
            remote_address=_remote_address(request),
        )
    )
