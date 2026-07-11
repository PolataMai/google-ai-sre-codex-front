from __future__ import annotations

from pydantic import Field

from rca_agent.domain.models import (
    Alert,
    Evidence,
    EvidenceKind,
    RootCauseCandidate,
    StrictModel,
)


class VerificationContext(StrictModel):
    alert: Alert
    evidence: list[Evidence] = Field(default_factory=list)


class VerificationResult(StrictModel):
    generated_evidence: list[Evidence] = Field(default_factory=list)
    supporting_verification_ids: list[str] = Field(default_factory=list)
    contradiction_ids: list[str] = Field(default_factory=list)


def verify_candidate(
    candidate: RootCauseCandidate,
    context: VerificationContext,
) -> VerificationResult:
    by_id = {item.id: item for item in context.evidence}
    candidate_evidence = [
        by_id[evidence_id]
        for evidence_id in candidate.supporting_evidence_ids
        if evidence_id in by_id
    ]
    runtime = [
        item
        for item in candidate_evidence
        if item.kind
        in {
            EvidenceKind.METRIC,
            EvidenceKind.LOG,
            EvidenceKind.TRACE,
            EvidenceKind.STACK,
        }
    ]
    changes = [item for item in candidate_evidence if item.kind == EvidenceKind.CHANGE]
    generated: list[Evidence] = []
    supporting_ids: list[str] = []
    contradiction_ids: list[str] = []

    if runtime and changes:
        first_runtime = min(item.occurred_at for item in runtime)
        latest_change = max(changes, key=lambda item: item.occurred_at)
        supports = latest_change.occurred_at <= first_runtime
        temporal = Evidence(
            id=f"verification:{candidate.id}:temporal-order",
            kind=EvidenceKind.VERIFICATION,
            source="verification-engine",
            occurred_at=max(latest_change.occurred_at, first_runtime),
            summary=(
                "candidate change preceded the first runtime failure"
                if supports
                else "candidate change occurred after the first runtime failure"
            ),
            attributes={
                "check": "temporal_order",
                "outcome": "supports" if supports else "contradicts",
                "strength": "supporting" if supports else "strong",
                "change_at": latest_change.occurred_at.isoformat(),
                "first_failure_at": first_runtime.isoformat(),
            },
            reference=f"derived://verification/{candidate.id}/temporal-order",
            query={"candidate_id": candidate.id},
        )
        generated.append(temporal)
        if supports:
            supporting_ids.append(temporal.id)
        else:
            contradiction_ids.append(temporal.id)

    for item in context.evidence:
        if item.kind != EvidenceKind.VERIFICATION:
            continue
        check = item.attributes.get("check")
        outcome = item.attributes.get("outcome")
        config_key = item.attributes.get("config_key")
        matches_config = config_key in {None, candidate.configuration_key}
        if check in {"compare_instances", "rollback_result"} and matches_config:
            if outcome == "supports":
                supporting_ids.append(item.id)
            elif outcome == "contradicts":
                contradiction_ids.append(item.id)

    return VerificationResult(
        generated_evidence=generated,
        supporting_verification_ids=list(dict.fromkeys(supporting_ids)),
        contradiction_ids=list(dict.fromkeys(contradiction_ids)),
    )
