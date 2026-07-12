from collections.abc import Iterator
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from rca_agent.api.app import create_app


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as test_client:
        yield test_client


def test_health_and_scenario_catalog(client: TestClient) -> None:
    health = client.get("/health")
    scenarios = client.get("/api/v1/scenarios")

    assert health.status_code == 200
    assert health.json() == {"status": "ok", "service": "evidence-driven-rca-agent"}
    assert scenarios.status_code == 200
    assert scenarios.json()[0]["id"] == "wallet-nacos-timeout"


def test_scenario_investigation_returns_confirmed_report(client: TestClient) -> None:
    created = client.post(
        "/api/v1/investigations",
        json={"scenario_id": "wallet-nacos-timeout"},
    )

    assert created.status_code == 201
    investigation_id = created.json()["id"]
    loaded = client.get(f"/api/v1/investigations/{investigation_id}")
    report = client.get(f"/api/v1/investigations/{investigation_id}/report")

    assert loaded.status_code == 200
    assert loaded.json()["status"] == "completed"
    assert report.status_code == 200
    assert report.json()["status"] == "confirmed"
    assert report.json()["confidence"] >= 85


def test_unknown_investigation_has_stable_error(client: TestClient) -> None:
    response = client.get("/api/v1/investigations/00000000-0000-0000-0000-000000000000")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "investigation_not_found"


def test_unknown_scenario_has_stable_error(client: TestClient) -> None:
    response = client.post(
        "/api/v1/investigations",
        json={"scenario_id": "does-not-exist"},
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "scenario_not_found"


def test_unknown_internal_error_is_stable_and_does_not_leak_details() -> None:
    app = create_app()
    app.state.investigation_service.create = AsyncMock(
        side_effect=RuntimeError("secret database password")
    )

    with TestClient(app, raise_server_exceptions=False) as test_client:
        response = test_client.post(
            "/api/v1/investigations",
            json={"scenario_id": "wallet-nacos-timeout"},
        )

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    assert "secret" not in response.text


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {
            "scenario_id": "wallet-nacos-timeout",
            "alert": {
                "service": "wallet-service",
                "environment": "production",
                "cluster": "hz-prod-01",
                "alert_time": "2026-07-11T15:20:30+08:00",
                "metric": "http_server_error_rate",
                "current_value": 35,
                "threshold": 5,
            },
        },
    ],
)
def test_creation_requires_exactly_one_input(
    client: TestClient, payload: dict[str, object]
) -> None:
    response = client.post("/api/v1/investigations", json=payload)

    assert response.status_code == 422
