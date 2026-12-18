from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_department_catalog_access,
    require_permission,
)
from app.modules.identity.models import Department
from app.modules.identity.schemas import DepartmentResponse
from app.modules.identity.service import record_audit_event

router = APIRouter(prefix="/departments")
DatabaseSession = Annotated[Session, Depends(get_db)]
DepartmentManager = Annotated[AuthenticatedUser, Depends(require_permission("departments:manage"))]


class DepartmentCatalogEntry(DepartmentResponse):
    is_active: bool


class DepartmentCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)

    @field_validator("code", "name")
    @classmethod
    def normalize(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This value must not be blank.")
        return value


class DepartmentUpdate(DepartmentCreate):
    is_active: bool


@router.get("", response_model=list[DepartmentCatalogEntry], name="list-departments")
def list_departments(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser, Depends(require_any_permission("departments:manage", "fuel:manage"))
    ],
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    include_inactive: bool = False,
) -> list[DepartmentCatalogEntry]:
    if include_inactive and not actor.has_permission("departments:manage"):
        raise HTTPException(
            status_code=403,
            detail={"code": "PERMISSION_DENIED", "message": "Department management is required."},
        )
    statement = select(Department)
    if not include_inactive:
        statement = statement.where(Department.is_active.is_(True))
    rows = session.scalars(
        statement.order_by(Department.code, Department.id).offset(offset).limit(limit)
    )
    return [
        DepartmentCatalogEntry(id=row.id, code=row.code, name=row.name, is_active=row.is_active)
        for row in rows
    ]


def _save_department(
    session: Session,
    department: Department,
    actor: AuthenticatedUser,
    request: Request,
    action: str,
    before: dict[str, object] | None = None,
) -> DepartmentCatalogEntry:
    try:
        session.flush()
        record_audit_event(
            session,
            action=action,
            entity_type="department",
            entity_id=department.id,
            actor_id=actor.id,
            remote_address=request.client.host if request.client else None,
            before_data=before,
            after_data={
                "code": department.code,
                "name": department.name,
                "is_active": department.is_active,
            },
        )
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail={"code": "DEPARTMENT_CONFLICT", "message": "Department code already exists."},
        ) from exc
    return DepartmentCatalogEntry(
        id=department.id, code=department.code, name=department.name, is_active=department.is_active
    )


@router.post("", response_model=DepartmentCatalogEntry, status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreate, request: Request, session: DatabaseSession, actor: DepartmentManager
) -> DepartmentCatalogEntry:
    code = payload.code.upper()
    if session.scalar(select(Department.id).where(func.lower(Department.code) == code.lower())):
        raise HTTPException(
            status_code=409,
            detail={"code": "DEPARTMENT_CONFLICT", "message": "Department code already exists."},
        )
    department = Department(code=code, name=payload.name, is_active=True)
    session.add(department)
    return _save_department(session, department, actor, request, "department.created")


@router.put("/{department_id}", response_model=DepartmentCatalogEntry)
def update_department(
    department_id: UUID,
    payload: DepartmentUpdate,
    request: Request,
    session: DatabaseSession,
    actor: DepartmentManager,
) -> DepartmentCatalogEntry:
    department = session.scalar(
        select(Department).where(Department.id == department_id).with_for_update()
    )
    if department is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "DEPARTMENT_NOT_FOUND", "message": "The department was not found."},
        )
    code = payload.code.upper()
    duplicate = session.scalar(
        select(Department.id).where(
            func.lower(Department.code) == code.lower(), Department.id != department_id
        )
    )
    if duplicate:
        raise HTTPException(
            status_code=409,
            detail={"code": "DEPARTMENT_CONFLICT", "message": "Department code already exists."},
        )
    before = {"code": department.code, "name": department.name, "is_active": department.is_active}
    department.code, department.name, department.is_active = code, payload.name, payload.is_active
    return _save_department(session, department, actor, request, "department.updated", before)


@router.get(
    "/{department_id}",
    response_model=DepartmentResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Department access denied."},
        404: {"model": ErrorResponse, "description": "Department was not found."},
    },
    dependencies=[Depends(require_department_catalog_access)],
    name="get-department",
)
def get_department(
    department_id: UUID,
    session: DatabaseSession,
) -> DepartmentResponse:
    department = session.execute(
        select(Department).where(Department.id == department_id, Department.is_active.is_(True))
    ).scalar_one_or_none()
    if department is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "DEPARTMENT_NOT_FOUND", "message": "The department was not found."},
        )
    return DepartmentResponse(id=department.id, code=department.code, name=department.name)
