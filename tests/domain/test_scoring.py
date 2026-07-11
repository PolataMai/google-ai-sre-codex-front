from datetime import datetime, timedelta

from rca_agent.domain.models import (
    CandidateStatus,
    Evidence,
    EvidenceKind,
    RootCauseCandidate,
)
from rca_agent.domain.scoring import score_candidate

BASE_TIME = datetime.fromisoformat("2026-07-11T15:20:02+08:00")


def test_high_numeric_score_cannot_confirm_without_recovery_verification() -> None:
    evidence = _complete_evidence(include_recovery=False)
    candidate = _candidate(evidence)

    result = score_candidate(candidate, {item.id: item for item in evidence})

    assert result.total_score >= 70
    assert result.status == CandidateStatus.HIGH_PROBABILITY


def test_confirmed_requires_runtime_code_change_and_recovery() -> None:
    evidence = _complete_evidence(include_recovery=True)
    candidate = _candidate(evidence)

    result = score_candidate(candidate, {item.id: item for item in evidence})

    assert result.status == CandidateStatus.CONFIRMED
    assert result.confidence >= 85
    assert result.score.total == result.total_score


def test_strong_time_contradiction_rules_candidate_out() -> None:
    evidence = _complete_evidence(include_recovery=True)
    evidence_by_id = {item.id: item for item in evidence}
    evidence_by_id["change"] = _evidence(
        "change",
        EvidenceKind.CHANGE,
        BASE_TIME + timedelta(seconds=30),
        {"change_type": "config", "config_key": "wallet.channel.routing"},
    )
    evidence_by_id["temporal-contradiction"] = _evidence(
        "temporal-contradiction",
        EvidenceKind.VERIFICATION,
        BASE_TIME + timedelta(seconds=30),
        {"outcome": "contradicts", "strength": "strong", "check": "temporal_order"},
    )
    candidate = _candidate(list(evidence_by_id.values())).model_copy(
        update={"contradiction_ids": ["temporal-contradiction"]}
    )

    result = score_candidate(candidate, evidence_by_id)

    assert result.status == CandidateStatus.RULED_OUT
    assert result.score.contradiction_penalty == 15


def test_missing_code_and_change_evidence_stays_needs_verification() -> None:
    evidence = [
        item
        for item in _complete_evidence(True)
        if item.kind not in {EvidenceKind.CODE, EvidenceKind.CHANGE}
    ]
    candidate = _candidate(evidence)

    result = score_candidate(candidate, {item.id: item for item in evidence})

    assert result.status == CandidateStatus.NEEDS_VERIFICATION


def _candidate(evidence: list[Evidence]) -> RootCauseCandidate:
    verification_ids = [item.id for item in evidence if item.kind == EvidenceKind.VERIFICATION]
    return RootCauseCandidate(
        id="candidate-config",
        category="configuration",
        title="Malformed wallet routing YAML",
        description="The timeout value was removed.",
        configuration_key="wallet.channel.routing",
        supporting_evidence_ids=[
            item.id for item in evidence if item.kind != EvidenceKind.VERIFICATION
        ],
        verification_ids=verification_ids,
    )


def _complete_evidence(include_recovery: bool) -> list[Evidence]:
    records = [
        _evidence("metric", EvidenceKind.METRIC, BASE_TIME, {"value": 35.0}),
        _evidence(
            "trace",
            EvidenceKind.TRACE,
            BASE_TIME,
            {"error": True, "first_error_span": "channel-router.selectChannel"},
        ),
        _evidence(
            "code",
            EvidenceKind.CODE,
            BASE_TIME,
            {"on_failure_path": True, "config_key": "wallet.channel.routing"},
        ),
        _evidence(
            "change",
            EvidenceKind.CHANGE,
            BASE_TIME - timedelta(seconds=12),
            {"change_type": "config", "config_key": "wallet.channel.routing"},
        ),
        _evidence(
            "scope",
            EvidenceKind.VERIFICATION,
            BASE_TIME,
            {"outcome": "supports", "check": "compare_instances"},
        ),
    ]
    if include_recovery:
        records.append(
            _evidence(
                "recovery",
                EvidenceKind.VERIFICATION,
                BASE_TIME + timedelta(minutes=10),
                {
                    "outcome": "supports",
                    "check": "rollback_result",
                    "result": "recovered",
                },
            )
        )
    return records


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
