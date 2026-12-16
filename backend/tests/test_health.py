from collections.abc import Iterator

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.db.session import get_db
from app.main import app, create_app

client = TestClient(app)


def test_liveness_returns_service_status() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "CLZ Integrated Stores Management API",
    }


def test_react_development_origin_passes_cors_preflight(monkeypatch) -> None:
    origin = "http://localhost:5173"
    monkeypatch.setenv("CORS_ORIGINS", f'["{origin}"]')
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as api:
            response = api.options(
                "/api/v1/health",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "GET",
                    "Access-Control-Request-Headers": "content-type",
                },
            )
    finally:
        get_settings.cache_clear()

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"


def test_invalid_request_uses_shared_validation_error_shape() -> None:
    def unused_db() -> Iterator[None]:
        yield None

    app.dependency_overrides[get_db] = unused_db
    try:
        response = client.post(
            "/api/v1/auth/login",
            json={"username": "", "password": "invalid"},
        )
    finally:
        app.dependency_overrides.pop(get_db, None)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "details" in response.json()["error"]


def test_openapi_documents_health_endpoints() -> None:
    response = client.get("/openapi.json")

    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/api/v1/health" in paths
    assert "/api/v1/health/ready" in paths


def test_openapi_documents_shared_api_error_responses() -> None:
    response = client.get("/openapi.json")
    schema = response.json()

    for path, path_item in schema["paths"].items():
        if path.startswith("/api/v1/") and not path.startswith("/api/v1/health"):
            for method, operation in path_item.items():
                if method in {"get", "post", "put", "patch", "delete"}:
                    unauthorized = operation["responses"]["401"]["content"]["application/json"]
                    assert unauthorized["schema"]["$ref"].endswith("/ErrorResponse")
        for method, operation in path_item.items():
            if method in {"get", "post", "put", "patch", "delete"}:
                invalid = operation["responses"].get("422")
                if invalid is not None:
                    response_schema = invalid["content"]["application/json"]["schema"]
                    assert response_schema["$ref"].endswith("/ErrorResponse")

    report_content = schema["paths"]["/api/v1/reports/{report_name}"]["get"]["responses"]["200"][
        "content"
    ]
    assert {
        "application/json",
        "text/csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/pdf",
    } <= report_content.keys()
    audit_content = schema["paths"]["/api/v1/audit-logs"]["get"]["responses"]["200"]["content"]
    assert {"application/json", "text/csv"} <= audit_content.keys()
