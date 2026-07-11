from __future__ import annotations

from collections.abc import Mapping

from rca_agent.domain.models import (
    CandidateStatus,
    Evidence,
    EvidenceKind,
    RootCauseCandidate,
    ScoreBreakdown,
)

RUNTIME_KINDS = {
    EvidenceKind.METRIC,
    EvidenceKind.LOG,
    EvidenceKind.TRACE,
    EvidenceKind.STACK,
}


def score_candidate(
    candidate: RootCauseCandidate,
    evidence_by_id: Mapping[str, Evidence],
) -> RootCauseCandidate:
    supporting = [
        evidence_by_id[evidence_id]
        for evidence_id in candidate.supporting_evidence_ids
        if evidence_id in evidence_by_id
    ]
    verifications = [
        evidence_by_id[evidence_id]
        for evidence_id in candidate.verification_ids
        if evidence_id in evidence_by_id
    ]
    contradictions = [
        evidence_by_id[evidence_id]
        for evidence_id in candidate.contradiction_ids
        if evidence_id in evidence_by_id
    ]

    runtime = [item for item in supporting if item.kind in RUNTIME_KINDS]
    traces = [
        item
        for item in runtime
        if item.kind == EvidenceKind.TRACE
        and item.attributes.get("error") is True
        and item.attributes.get("first_error_span")
    ]
    code = [
        item
        for item in supporting
        if item.kind == EvidenceKind.CODE and item.attributes.get("on_failure_path") is True
    ]
    changes = [item for item in supporting if item.kind == EvidenceKind.CHANGE]
    scope_checks = [
        item
        for item in verifications
        if item.attributes.get("check") == "compare_instances"
        and item.attributes.get("outcome") == "supports"
    ]
    recovery_checks = [
        item
        for item in verifications
        if item.attributes.get("check") == "rollback_result"
        and item.attributes.get("outcome") == "supports"
        and item.attributes.get("result") == "recovered"
    ]

    time_is_valid = _time_is_valid(changes, runtime)
    temporal_score = _temporal_score(changes, runtime)
    breakdown = ScoreBreakdown(
        temporal=temporal_score,
        trace=20 if traces else 0,
        code=20 if code else 0,
        change=15 if changes else 0,
        scope=10 if scope_checks else 0,
        validation=15 if recovery_checks else 0,
        contradiction_penalty=15 * len(contradictions),
    )
    total = breakdown.total
    strong_contradiction = any(
        item.attributes.get("strength") == "strong"
        and item.attributes.get("outcome") == "contradicts"
        for item in contradictions
    )

    has_runtime = bool(runtime)
    has_code = bool(code)
    has_change = bool(changes)
    if strong_contradiction or not time_is_valid:
        status = CandidateStatus.RULED_OUT
    elif (
        total >= 85
        and has_runtime
        and has_code
        and has_change
        and bool(recovery_checks)
        and not contradictions
    ):
        status = CandidateStatus.CONFIRMED
    elif total >= 70 and has_runtime and (has_code or has_change):
        status = CandidateStatus.HIGH_PROBABILITY
    elif total < 30:
        status = CandidateStatus.RULED_OUT
    else:
        status = CandidateStatus.NEEDS_VERIFICATION

    return candidate.model_copy(
        deep=True,
        update={
            "score": breakdown,
            "total_score": total,
            "confidence": total,
            "status": status,
        },
    )


def _time_is_valid(changes: list[Evidence], runtime: list[Evidence]) -> bool:
    if not changes or not runtime:
        return True
    return min(item.occurred_at for item in changes) <= min(item.occurred_at for item in runtime)


def _temporal_score(changes: list[Evidence], runtime: list[Evidence]) -> int:
    if not changes or not runtime or not _time_is_valid(changes, runtime):
        return 0
    first_runtime = min(item.occurred_at for item in runtime)
    preceding_changes = [item for item in changes if item.occurred_at <= first_runtime]
    if not preceding_changes:
        return 0
    elapsed_seconds = (
        first_runtime - max(item.occurred_at for item in preceding_changes)
    ).total_seconds()
    if elapsed_seconds <= 2 * 60 * 60:
        return 20
    if elapsed_seconds <= 24 * 60 * 60:
        return 10
    return 0
