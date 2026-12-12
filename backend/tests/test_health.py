from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_liveness_returns_service_status() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "CLZ Integrated Stores Management API",
    }


def test_openapi_documents_health_endpoints() -> None:
    response = client.get("/openapi.json")

    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/api/v1/health" in paths
    assert "/api/v1/health/ready" in paths
