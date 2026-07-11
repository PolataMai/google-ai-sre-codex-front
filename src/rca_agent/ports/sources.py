from __future__ import annotations

from datetime import datetime
from typing import Protocol
from uuid import UUID

from pydantic import Field, model_validator

from rca_agent.domain.models import (
    Alert,
    Evidence,
    GraphEdge,
    GraphNode,
    Investigation,
    StrictModel,
)


class QueryWindow(StrictModel):
    start: datetime
    end: datetime

    @model_validator(mode="after")
    def validate_boundaries(self) -> QueryWindow:
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class CodeGraphSnapshot(StrictModel):
    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)


class EvidenceSource(Protocol):
    name: str

    async def search(self, alert: Alert, window: QueryWindow) -> list[Evidence]: ...


class MetricsSource(EvidenceSource, Protocol):
    pass


class LogSource(EvidenceSource, Protocol):
    pass


class TraceSource(EvidenceSource, Protocol):
    pass


class ChangeSource(EvidenceSource, Protocol):
    pass


class VerificationSource(EvidenceSource, Protocol):
    pass


class CodeGraphSource(Protocol):
    name: str

    async def load(self, service: str, version: str | None = None) -> CodeGraphSnapshot: ...


class InvestigationRepository(Protocol):
    async def save(self, investigation: Investigation) -> None: ...

    async def get(self, investigation_id: UUID) -> Investigation | None: ...

