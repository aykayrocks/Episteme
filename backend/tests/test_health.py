"""API tests: send real requests to the app and check the replies."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient


def test_reports_healthy_when_the_database_works(client: TestClient) -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "healthy",
        "database": "connected",
        "schema_version": "0010",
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


@pytest.mark.parametrize("came_from", ["cross-site", "same-site"])
def test_other_websites_cannot_use_the_backend(client: TestClient, came_from: str) -> None:
    headers = {"Sec-Fetch-Site": came_from, "Sec-Fetch-Mode": "no-cors"}

    assert client.get("/api/health", headers=headers).status_code == 403
    assert client.post("/api/papers/1/profile", headers=headers).status_code == 403


def test_our_own_page_and_plain_links_work(client: TestClient) -> None:
    own = {"Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors"}
    link = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate"}

    assert client.get("/api/health", headers=own).status_code == 200
    assert client.get("/api/health", headers=link).status_code == 200
    assert client.post("/api/papers/1/profile", headers=link).status_code == 403
