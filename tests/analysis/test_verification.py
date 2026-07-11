from datetime import datetime, timedelta

from rca_agent.analysis.verification import VerificationContext, verify_candidate
from rca_agent.domain.models import Alert, Evidence, EvidenceKind, RootCauseCandidate

BASE_TIME = datetime.fromisoformat("2026-07-11T15:20:02+08:00")


def test_verifier_emits_strong_contradiction_when_change_follows_failure() -> None:
    runtime = _evidence("runtime", EvidenceKind.LOG, BASE_TIME, {"config_key": "key"})
    change = _evidence(
        "change",
        EvidenceKind.CHANGE,
        BASE_TIME + timedelta(seconds=5),
        {"change_type": "config", "config_key": "key"},
    )
    candidate = _candidate([runtime.id, change.id])

    result = verify_candidate(
        candidate, VerificationContext(alert=_alert(), evidence=[runtime, change])
    )

    assert len(result.generated_evidence) == 1
    assert result.generated_evidence[0].attributes["outcome"] == "contradicts"
    assert result.generated_evidence[0].attributes["strength"] == "strong"
    assert result.contradiction_ids == [result.generated_evidence[0].id]


def test_verifier_collects_matching_control_and_rollback_checks() -> None:
    runtime = _evidence("runtime", EvidenceKind.LOG, BASE_TIME, {"config_key": "key"})
    change = _evidence(
        "change",
        EvidenceKind.CHANGE,
        BASE_TIME - timedelta(seconds=12),
        {"change_type": "config", "config_key": "key"},
    )
    control = _evidence(
        "control",
        EvidenceKind.VERIFICATION,
        BASE_TIME,
        {"check": "compare_instances", "outcome": "supports"},
    )
    rollback = _evidence(
        "rollback",
        EvidenceKind.VERIFICATION,
        BASE_TIME + timedelta(minutes=10),
        {
            "check": "rollback_result",
            "outcome": "supports",
            "result": "recovered",
            "config_key": "key",
        },
    )
    candidate = _candidate([runtime.id, change.id])

    result = verify_candidate(
        candidate,
        VerificationContext(alert=_alert(), evidence=[runtime, change, control, rollback]),
    )

    assert set(result.supporting_verification_ids) >= {"control", "rollback"}
    assert result.contradiction_ids == []
    assert result.generated_evidence[0].attributes["outcome"] == "supports"


def _candidate(evidence_ids: list[str]) -> RootCauseCandidate:
    return RootCauseCandidate(
        id="config-candidate",
        category="configuration",
        title="configuration changed",
        description="test candidate",
        configuration_key="key",
        supporting_evidence_ids=evidence_ids,
    )


def _alert() -> Alert:
    return Alert(
        service="wallet-service",
        environment="production",
        cluster="hz-prod-01",
        alert_time=BASE_TIME,
        metric="error_rate",
        current_value=35,
        threshold=5,
    )


def _evidence(
    evidence_id: str,
    kind: EvidenceKind,
    occurred_at: datetime,
    attributes: dict[str, object],
) -> Evidence:
    return Evidence(
        id=evidence_id,
        kind=kind,
        source="test",
        occurred_at=occurred_at,
        summary=evidence_id,
        attributes=attributes,
    )
