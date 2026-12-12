from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import require_department_catalog_access
from app.modules.identity.models import Department
from app.modules.identity.schemas import DepartmentResponse

router = APIRouter(prefix="/departments")
DatabaseSession = Annotated[Session, Depends(get_db)]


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
