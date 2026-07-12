from datetime import datetime

import pytest

from rca_agent.adapters.memory import InMemoryInvestigationRepository, InMemorySource
from rca_agent.adapters.scenarios import ScenarioRegistry
from rca_agent.domain.models import EvidenceKind, Investigation, InvestigationStatus
from rca_agent.ports.sources import QueryWindow


def test_wallet_scenario_contains_both_evidence_lines_and_control_data() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")

    runtime_kinds = {e.kind for e in scenario.metrics + scenario.logs + scenario.traces}
    assert runtime_kinds >= {EvidenceKind.METRIC, EvidenceKind.LOG, EvidenceKind.TRACE}
    assert any(e.attributes.get("change_type") == "config" for e in scenario.changes)
    assert any(e.attributes.get("result") == "recovered" for e in scenario.verifications)
    assert scenario.alert.alert_time.isoformat() == "2026-07-11T15:20:30+08:00"
    assert scenario.changes[0].occurred_at.isoformat() == "2026-07-11T15:19:50+08:00"
    assert {node.kind for node in scenario.graph_nodes} >= {"Service", "API", "Method", "ConfigKey"}
    assert "wallet-v1-control" in scenario.control_instances


@pytest.mark.asyncio
async def test_in_memory_source_filters_window_and_returns_copies() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    source = InMemorySource("logs", scenario.logs)
    window = QueryWindow(
        start=datetime.fromisoformat("2026-07-11T15:20:01+08:00"),
        end=datetime.fromisoformat("2026-07-11T15:20:03+08:00"),
    )

    first = await source.search(scenario.alert, window)
    first[0].attributes["mutated"] = True
    second = await source.search(scenario.alert, window)

    assert first
    assert all(window.start <= item.occurred_at <= window.end for item in first)
    assert "mutated" not in second[0].attributes


@pytest.mark.asyncio
async def test_in_memory_source_does_not_return_another_services_evidence() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    source = InMemorySource("metrics", scenario.metrics)
    unrelated_alert = scenario.alert.model_copy(update={"service": "unrelated-service"})
    window = QueryWindow(
        start=datetime.fromisoformat("2026-07-11T15:00:00+08:00"),
        end=datetime.fromisoformat("2026-07-11T16:00:00+08:00"),
    )

    records = await source.search(unrelated_alert, window)

    assert records == []


@pytest.mark.asyncio
async def test_repository_returns_an_isolated_snapshot() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    now = scenario.alert.alert_time
    investigation = Investigation(alert=scenario.alert, created_at=now, updated_at=now)
    repository = InMemoryInvestigationRepository()

    await repository.save(investigation)
    loaded = await repository.get(investigation.id)
    assert loaded is not None
    loaded.status = InvestigationStatus.FAILED

    reloaded = await repository.get(investigation.id)
    assert reloaded is not None
    assert reloaded.status == InvestigationStatus.PENDING


def test_query_window_rejects_reversed_boundaries() -> None:
    with pytest.raises(ValueError, match="end must be after start"):
        QueryWindow(
            start=datetime.fromisoformat("2026-07-11T15:20:03+08:00"),
            end=datetime.fromisoformat("2026-07-11T15:20:01+08:00"),
        )


def test_registry_lists_scenario_metadata_without_exposing_raw_records() -> None:
    summaries = ScenarioRegistry.default().list()

    assert summaries[0].id == "wallet-nacos-timeout"
    assert summaries[0].title
    assert not hasattr(summaries[0], "logs")
