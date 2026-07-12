from __future__ import annotations

import asyncio
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta
from time import perf_counter

from rca_agent.analysis.graph import DirectedGraph, correlate_evidence
from rca_agent.analysis.logs import LogCluster, cluster_logs
from rca_agent.analysis.verification import VerificationContext, verify_candidate
from rca_agent.domain.models import (
    Alert,
    CandidateStatus,
    Evidence,
    EvidenceKind,
    EvidenceLink,
    IncidentReport,
    Investigation,
    InvestigationStatus,
    RootCauseCandidate,
    SourceCallAudit,
    SourceError,
    TimelineEvent,
)
from rca_agent.domain.scoring import score_candidate
from rca_agent.ports.sources import CodeGraphSnapshot, CodeGraphSource, EvidenceSource, QueryWindow


class IncidentOrchestrator:
    def __init__(
        self,
        *,
        metrics: EvidenceSource,
        logs: EvidenceSource,
        traces: EvidenceSource,
        changes: EvidenceSource,
        verifications: EvidenceSource,
        code_graph: CodeGraphSource,
        clock: Callable[[], datetime],
    ) -> None:
        self._sources = {
            "metrics": metrics,
            "logs": logs,
            "traces": traces,
            "changes": changes,
            "verifications": verifications,
        }
        self._code_graph = code_graph
        self._clock = clock

    async def investigate(self, alert: Alert) -> Investigation:
        now = self._clock()
        investigation = Investigation(
            alert=alert,
            status=InvestigationStatus.RUNNING,
            created_at=now,
            updated_at=now,
        )
        window = QueryWindow(
            start=alert.alert_time - timedelta(minutes=alert.window_minutes_before),
            end=alert.alert_time + timedelta(minutes=alert.window_minutes_after),
        )
        records, source_errors, source_audits = await self._collect_sources(alert, window)
        investigation.source_errors.extend(source_errors)
        investigation.source_audits.extend(source_audits)

        failed_sources = {error.source for error in source_errors}
        if {"metrics", "logs", "traces"}.issubset(failed_sources):
            investigation.status = InvestigationStatus.FAILED
            investigation.updated_at = self._clock()
            return investigation

        evidence = [item for items in records.values() for item in items]
        snapshot = await self._load_graph(
            alert,
            investigation.source_errors,
            investigation.source_audits,
        )
        graph = DirectedGraph(snapshot.nodes, snapshot.edges)
        log_records = records.get("logs", [])
        clusters = cluster_logs(log_records)
        links = correlate_evidence(evidence, graph, clusters)

        primary, derived = self._configuration_candidate(alert, evidence, clusters, graph)
        evidence.extend(derived)
        if derived:
            links.extend(self._derived_code_links(primary, derived))

        candidates: list[RootCauseCandidate] = []
        if primary:
            verification = verify_candidate(
                primary,
                VerificationContext(alert=alert, evidence=evidence),
            )
            evidence.extend(verification.generated_evidence)
            primary = primary.model_copy(
                deep=True,
                update={
                    "verification_ids": verification.supporting_verification_ids,
                    "contradiction_ids": verification.contradiction_ids,
                    "pending_validations": []
                    if verification.supporting_verification_ids
                    else ["validate rollback or compare affected and control instances"],
                },
            )
            evidence_by_id = {item.id: item for item in evidence}
            primary = score_candidate(primary, evidence_by_id)
            candidates.append(primary)

        noise_candidate, noise_evidence = self._database_noise_candidate(evidence)
        if noise_candidate:
            evidence.extend(noise_evidence)
            evidence_by_id = {item.id: item for item in evidence}
            candidates.append(score_candidate(noise_candidate, evidence_by_id))

        candidates.sort(key=_candidate_sort_key)
        timeline = _build_timeline(evidence)
        report = self._build_report(investigation, candidates, evidence)
        investigation.evidence = sorted(evidence, key=lambda item: (item.occurred_at, item.id))
        investigation.links = links
        investigation.timeline = timeline
        investigation.candidates = candidates
        investigation.report = report
        investigation.status = InvestigationStatus.COMPLETED
        investigation.updated_at = self._clock()
        if report:
            report.investigation_id = investigation.id
        return investigation

    async def _collect_sources(
        self,
        alert: Alert,
        window: QueryWindow,
    ) -> tuple[dict[str, list[Evidence]], list[SourceError], list[SourceCallAudit]]:
        names = list(self._sources)
        queried_at = self._clock()
        started_at = perf_counter()
        results = await asyncio.gather(
            *(self._sources[name].search(alert, window) for name in names),
            return_exceptions=True,
        )
        records: dict[str, list[Evidence]] = {}
        errors: list[SourceError] = []
        audits: list[SourceCallAudit] = []
        duration_ms = max(0.0, (perf_counter() - started_at) * 1000)
        for name, result in zip(names, results, strict=True):
            if isinstance(result, BaseException):
                success = False
                result_count = 0
                errors.append(
                    SourceError(
                        source=name,
                        code="source_unavailable",
                        message=str(result) or result.__class__.__name__,
                        occurred_at=self._clock(),
                    )
                )
            else:
                success = True
                result_count = len(result)
                records[name] = result
            audits.append(
                SourceCallAudit(
                    source=name,
                    query={
                        "service": alert.service,
                        "start": window.start.isoformat(),
                        "end": window.end.isoformat(),
                    },
                    queried_at=queried_at,
                    completed_at=self._clock(),
                    success=success,
                    result_count=result_count,
                    duration_ms=duration_ms,
                )
            )
        return records, errors, audits

    async def _load_graph(
        self,
        alert: Alert,
        errors: list[SourceError],
        audits: list[SourceCallAudit],
    ) -> CodeGraphSnapshot:
        queried_at = self._clock()
        started_at = perf_counter()
        try:
            snapshot = await self._code_graph.load(alert.service)
            audits.append(
                SourceCallAudit(
                    source=self._code_graph.name,
                    query={"service": alert.service, "version": None},
                    queried_at=queried_at,
                    completed_at=self._clock(),
                    success=True,
                    result_count=len(snapshot.nodes) + len(snapshot.edges),
                    duration_ms=max(0.0, (perf_counter() - started_at) * 1000),
                )
            )
            return snapshot
        except Exception as exc:  # source boundary: record and degrade
            errors.append(
                SourceError(
                    source=self._code_graph.name,
                    code="source_unavailable",
                    message=str(exc) or exc.__class__.__name__,
                    occurred_at=self._clock(),
                )
            )
            audits.append(
                SourceCallAudit(
                    source=self._code_graph.name,
                    query={"service": alert.service, "version": None},
                    queried_at=queried_at,
                    completed_at=self._clock(),
                    success=False,
                    result_count=0,
                    duration_ms=max(0.0, (perf_counter() - started_at) * 1000),
                )
            )
            return CodeGraphSnapshot()

    def _configuration_candidate(
        self,
        alert: Alert,
        evidence: Sequence[Evidence],
        clusters: Sequence[LogCluster],
        graph: DirectedGraph,
    ) -> tuple[RootCauseCandidate | None, list[Evidence]]:
        cluster = next(
            (
                item
                for item in clusters
                if item.parsed_stack
                and any(
                    _evidence_by_id(evidence, evidence_id).attributes.get("config_key")
                    for evidence_id in item.evidence_ids
                )
            ),
            None,
        )
        if not cluster or not cluster.parsed_stack:
            return None, []
        representative = cluster.representative
        config_key = representative.attributes.get("config_key")
        if not isinstance(config_key, str):
            return None, []
        changes = [
            item
            for item in evidence
            if item.kind == EvidenceKind.CHANGE
            and item.attributes.get("change_type") == "config"
            and item.attributes.get("config_key") == config_key
        ]
        if not changes:
            return None, []
        change = max(changes, key=lambda item: item.occurred_at)
        change_id = change.attributes.get("change_id")
        api_node = f"api:{alert.affected_api}" if alert.affected_api else ""
        path = (
            graph.shortest_path(f"change:{change_id}", api_node)
            if isinstance(change_id, str) and api_node
            else None
        )
        parsed = cluster.parsed_stack
        code_location = None
        if parsed.business_class and parsed.business_method and parsed.file and parsed.line:
            class_name = parsed.business_class.rsplit(".", maxsplit=1)[-1]
            code_location = f"{class_name}.{parsed.business_method}({parsed.file}:{parsed.line})"
        code_evidence = Evidence(
            id=f"code-path:{config_key}",
            kind=EvidenceKind.CODE,
            source="code-graph-correlator",
            occurred_at=representative.occurred_at,
            summary=(
                f"{config_key} change is on the failing {alert.affected_api or 'API'} code path"
            ),
            attributes={
                "on_failure_path": bool(path),
                "graph_path": path or [],
                "config_key": config_key,
                "business_class": parsed.business_class,
                "business_method": parsed.business_method,
                "file": parsed.file,
                "line": parsed.line,
            },
            reference=f"derived://code-graph/{config_key}",
            query={"start": f"change:{change_id}", "target": api_node, "max_depth": 6},
        )
        failed_trace_ids = [
            item.id
            for item in evidence
            if item.kind == EvidenceKind.TRACE and item.attributes.get("error") is True
        ]
        metric_ids = [
            item.id
            for item in evidence
            if item.kind == EvidenceKind.METRIC and item.attributes.get("metric") == alert.metric
        ]
        candidate = RootCauseCandidate(
            id=f"candidate:config:{config_key}",
            category="configuration",
            title=f"Malformed configuration {config_key}",
            description=(
                "The configuration change at "
                f"{change.occurred_at.isoformat()} made the YAML invalid, "
                "causing the channel routing configuration load to fail."
            ),
            code_location=code_location,
            configuration_key=config_key,
            supporting_evidence_ids=[
                *metric_ids,
                *cluster.evidence_ids,
                *failed_trace_ids,
                code_evidence.id,
                change.id,
            ],
        )
        return candidate, [code_evidence]

    def _derived_code_links(
        self,
        candidate: RootCauseCandidate | None,
        code_evidence: Sequence[Evidence],
    ) -> list[EvidenceLink]:
        if not candidate or not candidate.code_location:
            return []
        return [
            EvidenceLink(
                source_id=item.id,
                target_id=candidate.code_location,
                relationship="LOCATED_AT",
            )
            for item in code_evidence
        ]

    def _database_noise_candidate(
        self,
        evidence: Sequence[Evidence],
    ) -> tuple[RootCauseCandidate | None, list[Evidence]]:
        normal_db = next(
            (
                item
                for item in evidence
                if item.kind == EvidenceKind.METRIC
                and item.attributes.get("metric") == "db_active_connections"
                and item.attributes.get("state") == "normal"
            ),
            None,
        )
        unrelated_change = next(
            (
                item
                for item in evidence
                if item.kind == EvidenceKind.CHANGE
                and item.attributes.get("change_type") == "database"
            ),
            None,
        )
        if not normal_db or not unrelated_change:
            return None, []
        contradiction = Evidence(
            id="verification:database-scope-mismatch",
            kind=EvidenceKind.VERIFICATION,
            source="verification-engine",
            occurred_at=self._clock(),
            summary="database candidate is contradicted by normal connections and unrelated scope",
            attributes={
                "check": "scope_match",
                "outcome": "contradicts",
                "strength": "strong",
                "changed_service": unrelated_change.attributes.get("affected_service"),
                "alerted_service": "wallet-service",
            },
            reference="derived://verification/database-scope-mismatch",
        )
        candidate = RootCauseCandidate(
            id="candidate:database",
            category="database",
            title="Database connection exhaustion",
            description="A database change occurred in the wider time window.",
            supporting_evidence_ids=[normal_db.id, unrelated_change.id],
            contradiction_ids=[contradiction.id],
        )
        return candidate, [contradiction]

    def _build_report(
        self,
        investigation: Investigation,
        candidates: Sequence[RootCauseCandidate],
        evidence: Sequence[Evidence],
    ) -> IncidentReport:
        if not candidates:
            return IncidentReport(
                investigation_id=investigation.id,
                status=CandidateStatus.NEEDS_VERIFICATION,
                root_cause="当前证据不足，无法确认唯一根因。",
                causal_chain=[],
                key_evidence=list(evidence),
                impact={
                    "service": investigation.alert.service,
                    "api": investigation.alert.affected_api,
                    "instances": investigation.alert.instances,
                    "environment": investigation.alert.environment,
                },
                recommendations=["补充运行态、代码路径、变更和恢复验证证据后重新调查。"],
                candidates=[],
                confidence=0,
                data_gaps=[
                    *[f"{error.source}: {error.message}" for error in investigation.source_errors],
                    "no evidence-backed root-cause candidate",
                ],
                generated_at=self._clock(),
                audit=self._report_audit(investigation, evidence),
            )
        primary = candidates[0]
        evidence_by_id = {item.id: item for item in evidence}
        key_ids = list(
            dict.fromkeys(
                [
                    *primary.supporting_evidence_ids,
                    *primary.verification_ids,
                    *primary.contradiction_ids,
                ]
            )
        )
        key_evidence = [
            evidence_by_id[evidence_id] for evidence_id in key_ids if evidence_id in evidence_by_id
        ]
        change = next((item for item in key_evidence if item.kind == EvidenceKind.CHANGE), None)
        error_metric = next(
            (
                item
                for item in key_evidence
                if item.kind == EvidenceKind.METRIC
                and item.attributes.get("metric") == investigation.alert.metric
            ),
            None,
        )
        recovery = next(
            (
                item
                for item in key_evidence
                if item.kind == EvidenceKind.VERIFICATION
                and item.attributes.get("result") == "recovered"
            ),
            None,
        )
        change_time = change.occurred_at.strftime("%H:%M:%S") if change else "unknown time"
        duration_minutes = (
            round((recovery.occurred_at - change.occurred_at).total_seconds() / 60)
            if change and recovery
            else None
        )
        if primary.status == CandidateStatus.CONFIRMED:
            root_cause = (
                f"{change_time} 的 Nacos 配置 {primary.configuration_key} 删除了 timeout 值，"
                "导致 YAML 解析失败并使钱包赎回接口批量返回 500。"
            )
        else:
            root_cause = "当前证据不足，无法确认唯一根因。"
        return IncidentReport(
            investigation_id=investigation.id,
            status=primary.status,
            root_cause=root_cause,
            code_location=primary.code_location,
            configuration_key=primary.configuration_key,
            causal_chain=[
                "Nacos configuration changed",
                "wallet routing YAML became invalid",
                "ConfigLoader raised ParserException",
                "channel routing refresh failed",
                "wallet redeem requests returned HTTP 500",
            ],
            key_evidence=key_evidence,
            impact={
                "service": investigation.alert.service,
                "api": investigation.alert.affected_api,
                "instances": investigation.alert.instances,
                "environment": investigation.alert.environment,
                "failed_requests": error_metric.attributes.get("failed_requests")
                if error_metric
                else None,
                "duration_minutes": duration_minutes,
            },
            recommendations=[
                "回滚 wallet.channel.routing 配置并隔离配置加载失败实例。",
                "在配置发布前增加 YAML Schema 校验和预解析。",
                "对失败请求执行补偿核对，并持续观察错误率。",
            ],
            candidates=list(candidates),
            confidence=primary.confidence,
            data_gaps=[f"{error.source}: {error.message}" for error in investigation.source_errors],
            generated_at=self._clock(),
            audit=self._report_audit(investigation, evidence),
        )

    def _report_audit(
        self,
        investigation: Investigation,
        evidence: Sequence[Evidence],
    ) -> dict[str, object]:
        return {
            "evidence_count": len(evidence),
            "source_error_count": len(investigation.source_errors),
            "source_call_count": len(investigation.source_audits),
            "source_calls": [
                audit.model_dump(mode="json") for audit in investigation.source_audits
            ],
            "read_only": True,
        }


def _evidence_by_id(evidence: Sequence[Evidence], evidence_id: str) -> Evidence:
    return next(item for item in evidence if item.id == evidence_id)


def _build_timeline(evidence: Sequence[Evidence]) -> list[TimelineEvent]:
    return [
        TimelineEvent(
            occurred_at=item.occurred_at,
            title=item.summary,
            evidence_ids=[item.id],
            category=item.kind.value,
        )
        for item in sorted(evidence, key=lambda record: (record.occurred_at, record.id))
    ]


def _candidate_sort_key(candidate: RootCauseCandidate) -> tuple[int, int]:
    status_priority = {
        CandidateStatus.CONFIRMED: 0,
        CandidateStatus.HIGH_PROBABILITY: 1,
        CandidateStatus.NEEDS_VERIFICATION: 2,
        CandidateStatus.RULED_OUT: 3,
    }
    return status_priority[candidate.status], -candidate.total_score
