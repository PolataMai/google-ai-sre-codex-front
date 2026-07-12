from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any, Self
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _require_timezone(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("timestamp must be timezone-aware")
    return value


class EvidenceKind(StrEnum):
    METRIC = "metric"
    LOG = "log"
    TRACE = "trace"
    STACK = "stack"
    CODE = "code"
    CHANGE = "change"
    VERIFICATION = "verification"


class CandidateStatus(StrEnum):
    CONFIRMED = "confirmed"
    HIGH_PROBABILITY = "high_probability"
    NEEDS_VERIFICATION = "needs_verification"
    RULED_OUT = "ruled_out"


class InvestigationStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class Alert(StrictModel):
    service: str = Field(min_length=1)
    environment: str = Field(min_length=1)
    cluster: str = Field(min_length=1)
    alert_time: datetime
    metric: str = Field(min_length=1)
    current_value: float | str
    threshold: float | str
    affected_api: str | None = None
    instances: list[str] = Field(default_factory=list)
    trace_ids: list[str] = Field(default_factory=list)
    window_minutes_before: int = Field(default=120, ge=1, le=1440)
    window_minutes_after: int = Field(default=120, ge=1, le=1440)

    _timezone = field_validator("alert_time")(_require_timezone)


class Evidence(StrictModel):
    id: str = Field(min_length=1)
    kind: EvidenceKind
    source: str = Field(min_length=1)
    occurred_at: datetime
    summary: str = Field(min_length=1)
    attributes: dict[str, Any] = Field(default_factory=dict)
    reference: str | None = None
    query: dict[str, Any] = Field(default_factory=dict)
    reliability: float = Field(default=1.0, ge=0.0, le=1.0)

    _timezone = field_validator("occurred_at")(_require_timezone)


class EvidenceLink(StrictModel):
    source_id: str
    target_id: str
    relationship: str
    attributes: dict[str, Any] = Field(default_factory=dict)


class TimelineEvent(StrictModel):
    occurred_at: datetime
    title: str
    evidence_ids: list[str] = Field(default_factory=list)
    category: str

    _timezone = field_validator("occurred_at")(_require_timezone)


class GraphNode(StrictModel):
    id: str
    kind: str
    label: str
    attributes: dict[str, Any] = Field(default_factory=dict)


class GraphEdge(StrictModel):
    source_id: str
    target_id: str
    relationship: str
    attributes: dict[str, Any] = Field(default_factory=dict)


class SourceError(StrictModel):
    source: str
    code: str
    message: str
    occurred_at: datetime

    _timezone = field_validator("occurred_at")(_require_timezone)


class SourceCallAudit(StrictModel):
    source: str
    query: dict[str, Any] = Field(default_factory=dict)
    queried_at: datetime
    completed_at: datetime
    success: bool
    result_count: int = Field(ge=0)
    duration_ms: float = Field(ge=0)

    _queried_timezone = field_validator("queried_at")(_require_timezone)
    _completed_timezone = field_validator("completed_at")(_require_timezone)


class ScoreBreakdown(StrictModel):
    temporal: int = Field(default=0, ge=0, le=20)
    trace: int = Field(default=0, ge=0, le=20)
    code: int = Field(default=0, ge=0, le=20)
    change: int = Field(default=0, ge=0, le=15)
    scope: int = Field(default=0, ge=0, le=10)
    validation: int = Field(default=0, ge=0, le=15)
    contradiction_penalty: int = Field(default=0, ge=0)

    @property
    def total(self) -> int:
        positive = (
            self.temporal + self.trace + self.code + self.change + self.scope + self.validation
        )
        return max(0, min(100, positive - self.contradiction_penalty))


class RootCauseCandidate(StrictModel):
    id: str
    category: str
    title: str
    description: str
    code_location: str | None = None
    configuration_key: str | None = None
    supporting_evidence_ids: list[str] = Field(default_factory=list)
    contradiction_ids: list[str] = Field(default_factory=list)
    verification_ids: list[str] = Field(default_factory=list)
    pending_validations: list[str] = Field(default_factory=list)
    score: ScoreBreakdown = Field(default_factory=ScoreBreakdown)
    total_score: int = Field(default=0, ge=0, le=100)
    confidence: int = Field(default=0, ge=0, le=100)
    status: CandidateStatus = CandidateStatus.NEEDS_VERIFICATION


class IncidentReport(StrictModel):
    investigation_id: UUID
    status: CandidateStatus
    root_cause: str
    code_location: str | None = None
    configuration_key: str | None = None
    causal_chain: list[str] = Field(default_factory=list)
    key_evidence: list[Evidence] = Field(default_factory=list)
    impact: dict[str, Any] = Field(default_factory=dict)
    recommendations: list[str] = Field(default_factory=list)
    candidates: list[RootCauseCandidate] = Field(default_factory=list)
    confidence: int = Field(ge=0, le=100)
    data_gaps: list[str] = Field(default_factory=list)
    generated_at: datetime
    audit: dict[str, Any] = Field(default_factory=dict)

    _timezone = field_validator("generated_at")(_require_timezone)


class Investigation(StrictModel):
    id: UUID = Field(default_factory=uuid4)
    alert: Alert
    status: InvestigationStatus = InvestigationStatus.PENDING
    created_at: datetime
    updated_at: datetime
    timeline: list[TimelineEvent] = Field(default_factory=list)
    evidence: list[Evidence] = Field(default_factory=list)
    links: list[EvidenceLink] = Field(default_factory=list)
    candidates: list[RootCauseCandidate] = Field(default_factory=list)
    report: IncidentReport | None = None
    source_errors: list[SourceError] = Field(default_factory=list)
    source_audits: list[SourceCallAudit] = Field(default_factory=list)

    _created_timezone = field_validator("created_at")(_require_timezone)
    _updated_timezone = field_validator("updated_at")(_require_timezone)

    def deep_copy(self) -> Self:
        return self.model_copy(deep=True)
