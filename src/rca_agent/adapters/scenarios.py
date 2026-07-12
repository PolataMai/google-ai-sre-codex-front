from __future__ import annotations

from datetime import datetime

from pydantic import Field

from rca_agent.domain.models import Alert, Evidence, EvidenceKind, GraphEdge, GraphNode, StrictModel


class Scenario(StrictModel):
    id: str
    title: str
    description: str
    alert: Alert
    metrics: list[Evidence] = Field(default_factory=list)
    logs: list[Evidence] = Field(default_factory=list)
    traces: list[Evidence] = Field(default_factory=list)
    changes: list[Evidence] = Field(default_factory=list)
    verifications: list[Evidence] = Field(default_factory=list)
    graph_nodes: list[GraphNode] = Field(default_factory=list)
    graph_edges: list[GraphEdge] = Field(default_factory=list)
    affected_instances: list[str] = Field(default_factory=list)
    control_instances: list[str] = Field(default_factory=list)


class ScenarioSummary(StrictModel):
    id: str
    title: str
    description: str
    service: str
    alert_time: datetime


class ScenarioRegistry:
    def __init__(self, scenarios: list[Scenario]) -> None:
        self._scenarios = {scenario.id: scenario.model_copy(deep=True) for scenario in scenarios}

    @classmethod
    def default(cls) -> ScenarioRegistry:
        return cls([_wallet_nacos_scenario()])

    def get(self, scenario_id: str) -> Scenario:
        try:
            return self._scenarios[scenario_id].model_copy(deep=True)
        except KeyError as exc:
            raise KeyError(f"unknown scenario: {scenario_id}") from exc

    def list(self) -> list[ScenarioSummary]:
        return [
            ScenarioSummary(
                id=scenario.id,
                title=scenario.title,
                description=scenario.description,
                service=scenario.alert.service,
                alert_time=scenario.alert.alert_time,
            )
            for scenario in sorted(self._scenarios.values(), key=lambda item: item.id)
        ]


def _at(value: str) -> datetime:
    return datetime.fromisoformat(value)


def _evidence(
    evidence_id: str,
    kind: EvidenceKind,
    source: str,
    occurred_at: str,
    summary: str,
    attributes: dict[str, object],
    reference: str,
) -> Evidence:
    return Evidence(
        id=evidence_id,
        kind=kind,
        source=source,
        occurred_at=_at(occurred_at),
        summary=summary,
        attributes=attributes,
        reference=reference,
        query={"scenario": "wallet-nacos-timeout"},
    )


def _wallet_nacos_scenario() -> Scenario:
    stack = """java.lang.IllegalStateException: configuration refresh failed
    at com.acme.wallet.config.ChannelConfigRefresher.refresh(ChannelConfigRefresher.java:54)
Caused by: org.yaml.snakeyaml.parser.ParserException: expected <block end>, but found ':'
    at org.yaml.snakeyaml.parser.ParserImpl.parseBlockNode(ParserImpl.java:123)
    at com.acme.wallet.config.ConfigLoader.loadChannelConfig(ConfigLoader.java:126)
    at com.acme.wallet.router.ChannelRouter.reload(ChannelRouter.java:81)
"""
    alert = Alert(
        service="wallet-service",
        environment="production",
        cluster="hz-prod-01",
        alert_time=_at("2026-07-11T15:20:30+08:00"),
        metric="http_server_error_rate",
        current_value=35.0,
        threshold=5.0,
        affected_api="/wallet/redeem",
        instances=["wallet-v2-1", "wallet-v2-2", "wallet-v2-3"],
        trace_ids=["trace-wallet-failed-001"],
    )
    metrics = [
        _evidence(
            "metric-error-rate",
            EvidenceKind.METRIC,
            "demo-prometheus",
            "2026-07-11T15:20:15+08:00",
            "wallet redeem HTTP 500 rate rose from 0.1% to 35%",
            {
                "metric": "http_server_error_rate",
                "value": 35.0,
                "baseline": 0.1,
                "failed_requests": 24312,
                "api": "/wallet/redeem",
                "service": "wallet-service",
                "instances": ["wallet-v2-1", "wallet-v2-2", "wallet-v2-3"],
            },
            "demo://prometheus/error-rate",
        ),
        _evidence(
            "metric-error-recovered",
            EvidenceKind.METRIC,
            "demo-prometheus",
            "2026-07-11T15:30:55+08:00",
            "wallet redeem HTTP 500 rate returned to baseline after rollback",
            {
                "metric": "http_server_error_rate",
                "value": 0.1,
                "phase": "recovered",
                "api": "/wallet/redeem",
                "service": "wallet-service",
            },
            "demo://prometheus/error-rate-recovered",
        ),
        _evidence(
            "metric-db-noise",
            EvidenceKind.METRIC,
            "demo-prometheus",
            "2026-07-11T15:20:16+08:00",
            "database active connections remained within normal range",
            {
                "metric": "db_active_connections",
                "value": 22,
                "limit": 100,
                "state": "normal",
                "service": "wallet-service",
            },
            "demo://prometheus/db-connections",
        ),
    ]
    logs = [
        _evidence(
            f"log-parser-{index}",
            EvidenceKind.LOG,
            "demo-loki",
            f"2026-07-11T15:20:0{index + 1}+08:00",
            "SnakeYAML ParserException while loading channel routing configuration",
            {
                "message": f"traceId=trace-wallet-failed-00{index} user={24000 + index}\n{stack}",
                "exception_class": "org.yaml.snakeyaml.parser.ParserException",
                "config_key": "wallet.channel.routing",
                "instance": f"wallet-v2-{index}",
                "version": "wallet-v2",
                "trace_id": f"trace-wallet-failed-00{index}",
                "service": "wallet-service",
            },
            f"demo://loki/log-parser-{index}",
        )
        for index in range(1, 4)
    ]
    traces = [
        _evidence(
            "trace-failed",
            EvidenceKind.TRACE,
            "demo-otel",
            "2026-07-11T15:20:08+08:00",
            "channel-router.selectChannel was the first error span",
            {
                "trace_id": "trace-wallet-failed-001",
                "api": "/wallet/redeem",
                "instance": "wallet-v2-1",
                "version": "wallet-v2",
                "error": True,
                "service": "wallet-service",
                "first_error_span": "channel-router.selectChannel",
                "path": [
                    "gateway",
                    "wallet-service.redeem",
                    "channel-router.selectChannel",
                ],
                "config_key": "wallet.channel.routing",
            },
            "demo://otel/trace-wallet-failed-001",
        ),
        _evidence(
            "trace-control",
            EvidenceKind.TRACE,
            "demo-otel",
            "2026-07-11T15:20:09+08:00",
            "control instance using the old configuration completed normally",
            {
                "trace_id": "trace-wallet-control-001",
                "api": "/wallet/redeem",
                "instance": "wallet-v1-control",
                "version": "wallet-v1",
                "error": False,
                "service": "wallet-service",
                "path": [
                    "gateway",
                    "wallet-service.redeem",
                    "channel-router.selectChannel",
                    "mysql.updateRedeemOrder",
                ],
            },
            "demo://otel/trace-wallet-control-001",
        ),
    ]
    changes = [
        _evidence(
            "change-nacos-routing",
            EvidenceKind.CHANGE,
            "demo-nacos",
            "2026-07-11T15:19:50+08:00",
            "Nacos configuration wallet.channel.routing removed the timeout value",
            {
                "change_type": "config",
                "change_id": "nacos-151950",
                "config_key": "wallet.channel.routing",
                "before": "wallet:\n  channel:\n    timeout: 3000",
                "after": "wallet:\n  channel:\n    timeout:",
                "diff": "-    timeout: 3000\n+    timeout:",
                "namespace": "production",
                "operator": "ops-demo",
                "affected_service": "wallet-service",
            },
            "demo://nacos/change/nacos-151950",
        ),
        _evidence(
            "change-unrelated-index",
            EvidenceKind.CHANGE,
            "demo-db-change",
            "2026-07-11T14:45:00+08:00",
            "An index was added to the unrelated audit_event table",
            {
                "change_type": "database",
                "table": "audit_event",
                "operation": "add_index",
                "affected_service": "audit-service",
            },
            "demo://db-change/audit-index",
        ),
    ]
    verifications = [
        _evidence(
            "verification-control-instance",
            EvidenceKind.VERIFICATION,
            "demo-verifier",
            "2026-07-11T15:20:09+08:00",
            "instance that did not reload the new configuration remained healthy",
            {
                "check": "compare_instances",
                "outcome": "supports",
                "service": "wallet-service",
                "control_instance": "wallet-v1-control",
                "affected_instances": ["wallet-v2-1", "wallet-v2-2", "wallet-v2-3"],
            },
            "demo://verification/control-instance",
        ),
        _evidence(
            "verification-rollback",
            EvidenceKind.VERIFICATION,
            "demo-verifier",
            "2026-07-11T15:30:55+08:00",
            "configuration rollback restored the API error rate to baseline",
            {
                "check": "rollback_result",
                "outcome": "supports",
                "result": "recovered",
                "service": "wallet-service",
                "rollback_at": "2026-07-11T15:30:42+08:00",
                "config_key": "wallet.channel.routing",
                "error_rate_before": 35.0,
                "error_rate_after": 0.1,
            },
            "demo://verification/config-rollback",
        ),
    ]
    graph_nodes = [
        GraphNode(id="service:wallet-service", kind="Service", label="wallet-service"),
        GraphNode(id="api:/wallet/redeem", kind="API", label="POST /wallet/redeem"),
        GraphNode(
            id="method:WalletRedeemService.redeem",
            kind="Method",
            label="WalletRedeemService.redeem",
        ),
        GraphNode(
            id="method:ChannelRouter.selectChannel",
            kind="Method",
            label="ChannelRouter.selectChannel",
        ),
        GraphNode(
            id="method:ConfigLoader.loadChannelConfig",
            kind="Method",
            label="ConfigLoader.loadChannelConfig",
            attributes={"file": "ConfigLoader.java", "line": 126},
        ),
        GraphNode(
            id="config:wallet.channel.routing",
            kind="ConfigKey",
            label="wallet.channel.routing",
        ),
        GraphNode(id="change:nacos-151950", kind="Change", label="Nacos change at 15:19:50"),
    ]
    graph_edges = [
        GraphEdge(
            source_id="change:nacos-151950",
            target_id="config:wallet.channel.routing",
            relationship="CHANGED",
        ),
        GraphEdge(
            source_id="config:wallet.channel.routing",
            target_id="method:ConfigLoader.loadChannelConfig",
            relationship="READ_BY",
        ),
        GraphEdge(
            source_id="method:ConfigLoader.loadChannelConfig",
            target_id="method:ChannelRouter.selectChannel",
            relationship="SUPPLIES_CONFIG_TO",
        ),
        GraphEdge(
            source_id="method:ChannelRouter.selectChannel",
            target_id="method:WalletRedeemService.redeem",
            relationship="CALLED_BY",
        ),
        GraphEdge(
            source_id="method:WalletRedeemService.redeem",
            target_id="api:/wallet/redeem",
            relationship="HANDLES",
        ),
        GraphEdge(
            source_id="api:/wallet/redeem",
            target_id="service:wallet-service",
            relationship="EXPOSED_BY",
        ),
    ]
    return Scenario(
        id="wallet-nacos-timeout",
        title="Wallet Nacos routing configuration failure",
        description=(
            "Malformed routing YAML breaks channel selection and causes wallet redeem 500s."
        ),
        alert=alert,
        metrics=metrics,
        logs=logs,
        traces=traces,
        changes=changes,
        verifications=verifications,
        graph_nodes=graph_nodes,
        graph_edges=graph_edges,
        affected_instances=["wallet-v2-1", "wallet-v2-2", "wallet-v2-3"],
        control_instances=["wallet-v1-control"],
    )
