"""API tests: send real requests to the app and check the replies."""

from pathlib import Path

from fastapi.testclient import TestClient


def test_reports_healthy_when_the_database_works(client: TestClient) -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "healthy",
        "database": "connected",
        "schema_version": "0005",
    }


def test_reports_a_deleted_database(client: TestClient, database_path: Path) -> None:
    database_path.unlink()

    response = client.get("/api/health")

    assert response.status_code == 503
    assert response.json() == {
        "status": "unhealthy",
        "database": "unavailable",
        "schema_version": None,
    }


def test_reports_a_damaged_database(client: TestClient, database_path: Path) -> None:
    database_path.write_bytes(b"this is not a database" * 100)

    response = client.get("/api/health")

    assert response.status_code == 503
    assert "not a database" not in response.text


def test_refuses_requests_sent_to_another_name(client: TestClient) -> None:
    response = client.get("/api/health", headers={"Host": "evil.example"})

    assert response.status_code == 400
