from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from uuid import UUID

from rca_agent.adapters.memory import (
    InMemoryEvidenceSources,
    InMemoryInvestigationRepository,
)
from rca_agent.adapters.scenarios import ScenarioRegistry
from rca_agent.application.orchestrator import IncidentOrchestrator
from rca_agent.domain.models import Alert, IncidentReport, Investigation
from rca_agent.ports.sources import InvestigationRepository


class InvestigationNotFound(LookupError):
    def __init__(self, investigation_id: UUID) -> None:
        self.investigation_id = investigation_id
        super().__init__(f"investigation not found: {investigation_id}")


class InvestigationReportUnavailable(LookupError):
    def __init__(self, investigation_id: UUID) -> None:
        self.investigation_id = investigation_id
        super().__init__(f"investigation report unavailable: {investigation_id}")


class InvestigationService:
    def __init__(
        self,
        *,
        registry: ScenarioRegistry,
        repository: InvestigationRepository | None = None,
        clock: Callable[[], datetime],
        default_scenario_id: str = "wallet-nacos-timeout",
    ) -> None:
        self._registry = registry
        self._repository = repository or InMemoryInvestigationRepository()
        self._clock = clock
        self._default_scenario_id = default_scenario_id

    async def create(
        self,
        *,
        scenario_id: str | None = None,
        alert: Alert | None = None,
    ) -> Investigation:
        scenario = self._registry.get(scenario_id or self._default_scenario_id)
        sources = InMemoryEvidenceSources.from_scenario(scenario)
        orchestrator = IncidentOrchestrator(
            metrics=sources.metrics,
            logs=sources.logs,
            traces=sources.traces,
            changes=sources.changes,
            verifications=sources.verifications,
            code_graph=sources.code_graph,
            clock=self._clock,
        )
        investigation = await orchestrator.investigate(alert or scenario.alert)
        await self._repository.save(investigation)
        return investigation.deep_copy()

    async def get(self, investigation_id: UUID) -> Investigation:
        investigation = await self._repository.get(investigation_id)
        if investigation is None:
            raise InvestigationNotFound(investigation_id)
        return investigation

    async def report(self, investigation_id: UUID) -> IncidentReport:
        investigation = await self.get(investigation_id)
        if investigation.report is None:
            raise InvestigationReportUnavailable(investigation_id)
        return investigation.report.model_copy(deep=True)
