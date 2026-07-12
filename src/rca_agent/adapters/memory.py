from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from rca_agent.adapters.scenarios import Scenario
from rca_agent.domain.models import Alert, Evidence, Investigation
from rca_agent.ports.sources import CodeGraphSnapshot, QueryWindow


class InMemorySource:
    def __init__(self, name: str, records: list[Evidence]) -> None:
        self.name = name
        self._records = [record.model_copy(deep=True) for record in records]

    async def search(self, alert: Alert, window: QueryWindow) -> list[Evidence]:
        return [
            record.model_copy(deep=True)
            for record in self._records
            if window.start <= record.occurred_at <= window.end
            and _matches_service(
                record,
                alert.service,
                include_cross_service=self.name == "changes",
            )
        ]


class InMemoryCodeGraphSource:
    name = "demo-code-graph"

    def __init__(self, scenario: Scenario) -> None:
        self._snapshot = CodeGraphSnapshot(nodes=scenario.graph_nodes, edges=scenario.graph_edges)

    async def load(self, service: str, version: str | None = None) -> CodeGraphSnapshot:
        del service, version
        return self._snapshot.model_copy(deep=True)


@dataclass(frozen=True, slots=True)
class InMemoryEvidenceSources:
    metrics: InMemorySource
    logs: InMemorySource
    traces: InMemorySource
    changes: InMemorySource
    verifications: InMemorySource
    code_graph: InMemoryCodeGraphSource

    @classmethod
    def from_scenario(cls, scenario: Scenario) -> InMemoryEvidenceSources:
        return cls(
            metrics=InMemorySource("metrics", scenario.metrics),
            logs=InMemorySource("logs", scenario.logs),
            traces=InMemorySource("traces", scenario.traces),
            changes=InMemorySource("changes", scenario.changes),
            verifications=InMemorySource("verifications", scenario.verifications),
            code_graph=InMemoryCodeGraphSource(scenario),
        )


class InMemoryInvestigationRepository:
    def __init__(self) -> None:
        self._records: dict[UUID, Investigation] = {}

    async def save(self, investigation: Investigation) -> None:
        self._records[investigation.id] = investigation.model_copy(deep=True)

    async def get(self, investigation_id: UUID) -> Investigation | None:
        investigation = self._records.get(investigation_id)
        return investigation.model_copy(deep=True) if investigation else None


def _matches_service(
    record: Evidence,
    service: str,
    *,
    include_cross_service: bool,
) -> bool:
    if include_cross_service:
        return True
    record_service = record.attributes.get("service") or record.attributes.get("affected_service")
    return not isinstance(record_service, str) or record_service == service
