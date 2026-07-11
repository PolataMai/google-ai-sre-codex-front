from dataclasses import replace
from datetime import datetime

import pytest

from rca_agent.adapters.memory import (
    InMemoryEvidenceSources,
    InMemoryInvestigationRepository,
)
from rca_agent.adapters.scenarios import ScenarioRegistry
from rca_agent.application.orchestrator import IncidentOrchestrator
from rca_agent.application.service import InvestigationNotFound, InvestigationService
from rca_agent.domain.models import (
    CandidateStatus,
    EvidenceKind,
    InvestigationStatus,
)


@pytest.mark.asyncio
async def test_orchestrator_confirms_demo_root_cause_and_builds_closed_report() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    orchestrator = _orchestrator(InMemoryEvidenceSources.from_scenario(scenario))

    investigation = await orchestrator.investigate(scenario.alert)

    assert investigation.status == InvestigationStatus.COMPLETED
    assert investigation.report is not None
    assert investigation.candidates[0].status == CandidateStatus.CONFIRMED
    assert investigation.candidates[0].confidence >= 85
    assert "wallet.channel.routing" in investigation.report.root_cause
    assert investigation.report.code_location == (
        "ConfigLoader.loadChannelConfig(ConfigLoader.java:126)"
    )
    assert {item.kind for item in investigation.report.key_evidence} >= {
        EvidenceKind.METRIC,
        EvidenceKind.LOG,
        EvidenceKind.TRACE,
        EvidenceKind.CODE,
        EvidenceKind.CHANGE,
        EvidenceKind.VERIFICATION,
    }
    assert investigation.candidates[-1].status == CandidateStatus.RULED_OUT


@pytest.mark.asyncio
async def test_partial_source_failure_is_audited_without_losing_the_investigation() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    sources = InMemoryEvidenceSources.from_scenario(scenario)
    partial_sources = replace(sources, metrics=FailingSource("metrics"))

    investigation = await _orchestrator(partial_sources).investigate(scenario.alert)

    assert investigation.status == InvestigationStatus.COMPLETED
    assert investigation.source_errors[0].source == "metrics"
    assert investigation.report is not None
    assert "metrics: source unavailable" in investigation.report.data_gaps


@pytest.mark.asyncio
async def test_all_runtime_sources_failing_fails_investigation() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    sources = InMemoryEvidenceSources.from_scenario(scenario)
    failing_sources = replace(
        sources,
        metrics=FailingSource("metrics"),
        logs=FailingSource("logs"),
        traces=FailingSource("traces"),
    )

    investigation = await _orchestrator(failing_sources).investigate(scenario.alert)

    assert investigation.status == InvestigationStatus.FAILED
    assert investigation.report is None
    assert {error.source for error in investigation.source_errors} >= {"metrics", "logs", "traces"}


@pytest.mark.asyncio
async def test_service_persists_investigations_and_reports() -> None:
    registry = ScenarioRegistry.default()
    repository = InMemoryInvestigationRepository()
    service = InvestigationService(registry=registry, repository=repository, clock=_clock)

    created = await service.create(scenario_id="wallet-nacos-timeout")
    loaded = await service.get(created.id)
    report = await service.report(created.id)

    assert loaded.id == created.id
    assert report.investigation_id == created.id


@pytest.mark.asyncio
async def test_service_raises_a_domain_not_found_error() -> None:
    from uuid import UUID

    service = InvestigationService(
        registry=ScenarioRegistry.default(),
        repository=InMemoryInvestigationRepository(),
        clock=_clock,
    )

    with pytest.raises(InvestigationNotFound):
        await service.get(UUID(int=0))


class FailingSource:
    def __init__(self, name: str) -> None:
        self.name = name

    async def search(self, alert: object, window: object) -> list[object]:
        del alert, window
        raise TimeoutError("source unavailable")


def _orchestrator(sources: InMemoryEvidenceSources) -> IncidentOrchestrator:
    return IncidentOrchestrator(
        metrics=sources.metrics,
        logs=sources.logs,
        traces=sources.traces,
        changes=sources.changes,
        verifications=sources.verifications,
        code_graph=sources.code_graph,
        clock=_clock,
    )


def _clock() -> datetime:
    return datetime.fromisoformat("2026-07-11T15:31:00+08:00")
