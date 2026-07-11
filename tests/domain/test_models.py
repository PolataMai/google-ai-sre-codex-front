from datetime import datetime

import pytest
from pydantic import ValidationError

from rca_agent.domain.models import Alert, Evidence, EvidenceKind


def test_alert_requires_timezone_aware_timestamp() -> None:
    with pytest.raises(ValidationError, match="timezone-aware"):
        Alert(
            service="wallet-service",
            environment="production",
            cluster="hz-prod-01",
            alert_time=datetime(2026, 7, 11, 15, 20),
            metric="error_rate",
            current_value=35,
            threshold=5,
        )


def test_alert_rejects_unknown_fields(demo_alert_data: dict[str, object]) -> None:
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        Alert.model_validate({**demo_alert_data, "unknown": "value"})


def test_evidence_defaults_are_isolated() -> None:
    timestamp = datetime.fromisoformat("2026-07-11T15:20:02+08:00")
    first = Evidence(
        id="log-1",
        kind=EvidenceKind.LOG,
        source="demo-logs",
        occurred_at=timestamp,
        summary="parser error",
    )
    second = Evidence(
        id="log-2",
        kind=EvidenceKind.LOG,
        source="demo-logs",
        occurred_at=timestamp,
        summary="parser error",
    )

    first.attributes["instance"] = "wallet-1"

    assert second.attributes == {}


@pytest.fixture
def demo_alert_data() -> dict[str, object]:
    return {
        "service": "wallet-service",
        "environment": "production",
        "cluster": "hz-prod-01",
        "alert_time": "2026-07-11T15:20:30+08:00",
        "metric": "http_server_error_rate",
        "current_value": 35,
        "threshold": 5,
    }
