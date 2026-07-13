# Real Incident Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the in-memory-only execution path with a durable, read-only replay of one real or sanitized Kubernetes incident using Prometheus, Elastic, Tempo, Kubernetes, and PostgreSQL.

**Architecture:** Keep the existing Python/FastAPI modular monolith, but split scenario-specific diagnosis from orchestration, persist investigations and jobs in PostgreSQL, and run investigations through a recoverable worker. Source adapters share a bounded HTTP transport and return normalized evidence plus sanitized query metadata; the first replay runs in one cluster and does not introduce the later multi-cluster connector transport.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic 2, SQLAlchemy 2 async, Alembic, asyncpg, httpx, PostgreSQL, pytest, Ruff, mypy, uv.

## Global Constraints

- This plan implements only the 4–6 week `Real Incident Replay` milestone from `docs/superpowers/specs/2026-07-13-ai-sre-enterprise-platform-design.md`.
- Scope is exactly one Kubernetes cluster, one business service, one Prometheus, one Elastic, one Tempo, and one change source.
- The reference incident is Kubernetes Deployment revision `v42` followed by application errors and then recovery on a later healthy revision; it must have an authoritative root-cause label.
- All source access is read-only. Do not add rollback, scaling, isolation, traffic, or database mutation APIs.
- Persist Investigation, Evidence, EvidenceLink, SourceCallAudit, report, and durable job state in PostgreSQL.
- Store structured evidence, sanitized query metadata, bounded samples, and original references; do not copy full telemetry datasets.
- Use PostgreSQL for persistence and job leasing. Do not add Redis, Kafka, a graph database, or a workflow engine.
- Tempo is the reference OpenTelemetry Trace backend for this milestone.
- The LLM remains outside this milestone; deterministic investigation must continue to work without a model.
- A full Web UI, OIDC, multi-cluster outbound connector, and all five diagnostic domains belong to later plans.
- Preserve the existing demo scenario and its evidence gates while removing hard-coded wallet/Nacos prose from generic reporting.
- Every task follows test-driven development and ends with a focused commit.

---

## Planned File Structure

### Domain and ports

- `src/rca_agent/domain/models.py`: extend alerts and investigation states needed by real sources.
- `src/rca_agent/domain/jobs.py`: durable investigation-job value objects.
- `src/rca_agent/ports/sources.py`: normalized source result and source-bundle contracts.
- `src/rca_agent/ports/diagnostics.py`: diagnostic-pack input/output protocol.
- `src/rca_agent/ports/jobs.py`: durable queue protocol.

### Application

- `src/rca_agent/application/orchestrator.py`: consume normalized source results and diagnostic packs.
- `src/rca_agent/application/reporting.py`: generic evidence-backed report construction.
- `src/rca_agent/application/service.py`: create pending investigations and enqueue jobs.
- `src/rca_agent/application/worker.py`: claim, run, persist, and acknowledge investigation jobs.
- `src/rca_agent/application/factory.py`: construct scenario or real-source runners.

### Diagnostics

- `src/rca_agent/diagnostics/__init__.py`: diagnostic package boundary.
- `src/rca_agent/diagnostics/change.py`: generalize the current configuration-candidate logic to configuration and release changes.

### Persistence

- `src/rca_agent/adapters/postgres/database.py`: async engine and session factory.
- `src/rca_agent/adapters/postgres/tables.py`: SQLAlchemy table mappings.
- `src/rca_agent/adapters/postgres/repositories.py`: investigation and job implementations.
- `alembic.ini`, `migrations/env.py`, `migrations/versions/0001_replay_storage.py`: production schema migration.

### Real sources

- `src/rca_agent/config.py`: environment-backed runtime settings.
- `src/rca_agent/adapters/http.py`: bounded JSON HTTP transport and authentication.
- `src/rca_agent/adapters/prometheus.py`: Prometheus range-query mapping.
- `src/rca_agent/adapters/elastic.py`: Elastic log-search mapping.
- `src/rca_agent/adapters/tempo.py`: Tempo search and trace-detail mapping.
- `src/rca_agent/adapters/kubernetes.py`: Kubernetes events, deployment changes, and read-only recovery checks.
- `src/rca_agent/adapters/yaml_graph.py`: versioned static code/config graph for the replayed service.

### Runtime and verification

- `src/rca_agent/worker_main.py`: worker process entry point.
- `src/rca_agent/production_main.py`: credentialed production API entry point.
- `src/rca_agent/replay.py`: one-shot replay command.
- `tests/fixtures/real_replay/`: sanitized source responses and authoritative expected result.
- `tests/e2e/test_real_incident_replay.py`: deterministic end-to-end replay.
- `tests/smoke/test_live_sources.py`: opt-in smoke test against configured real endpoints.
- `docker-compose.replay.yml`: local PostgreSQL only.
- `README.md`: setup, migration, worker, replay, audit, and live-smoke instructions.

---

### Task 1: Normalize real-source contracts and investigation context

**Files:**
- Modify: `pyproject.toml`
- Modify: `src/rca_agent/domain/models.py`
- Modify: `src/rca_agent/ports/sources.py`
- Modify: `src/rca_agent/adapters/memory.py`
- Modify: `src/rca_agent/application/orchestrator.py`
- Modify: `tests/domain/test_models.py`
- Modify: `tests/application/test_orchestrator.py`

**Interfaces:**
- Produces: `SourceSearchResult(evidence: list[Evidence], query: dict[str, Any])`.
- Produces: `EvidenceSourceBundle` with five standard sources, a code graph, and named additional read-only sources.
- Extends: `CodeGraphSnapshot.query` so graph loads carry the same sanitized audit metadata as search sources.
- Produces: optional `Alert.namespace` and `Alert.workload` context.
- Produces: `InvestigationStatus.PARTIAL` for completed investigations with source gaps.
- Existing `EvidenceSource.search()` changes from `list[Evidence]` to `SourceSearchResult`.

- [ ] **Step 1: Add failing domain and source-contract tests**

```python
# tests/domain/test_models.py
from rca_agent.domain.models import Alert, InvestigationStatus
from rca_agent.ports.sources import SourceSearchResult


def test_real_alert_accepts_kubernetes_context() -> None:
    alert = Alert(
        service="checkout-service",
        environment="production",
        cluster="prod-a",
        namespace="payments",
        workload="checkout-api",
        alert_time="2026-07-13T10:00:00+08:00",
        metric="http_server_error_rate",
        current_value=12,
        threshold=5,
    )

    assert alert.namespace == "payments"
    assert alert.workload == "checkout-api"
    assert InvestigationStatus.PARTIAL.value == "partial"


def test_source_result_keeps_sanitized_query_separate_from_evidence() -> None:
    result = SourceSearchResult(query={"service": "checkout-service"})

    assert result.evidence == []
    assert result.query == {"service": "checkout-service"}
```

- [ ] **Step 2: Run the focused tests and verify they fail**

Run: `uv run pytest tests/domain/test_models.py -q`

Expected: FAIL because `Alert.namespace`, `InvestigationStatus.PARTIAL`, or `SourceSearchResult` does not exist.

- [ ] **Step 3: Add dependencies and implement the contracts**

```toml
# pyproject.toml — replace httpx2 and add production persistence/HTTP dependencies
dependencies = [
  "alembic>=1.15,<2",
  "asyncpg>=0.30,<1",
  "fastapi>=0.115,<1",
  "httpx>=0.28,<1",
  "pydantic>=2.10,<3",
  "sqlalchemy[asyncio]>=2.0,<3",
  "uvicorn[standard]>=0.34,<1",
]

[dependency-groups]
dev = [
  "aiosqlite>=0.21,<1",
  "mypy>=1.15,<2",
  "pytest>=8.3,<9",
  "pytest-asyncio>=0.25,<1",
  "ruff>=0.11,<1",
]
```

```python
# src/rca_agent/domain/models.py
class InvestigationStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    PARTIAL = "partial"
    FAILED = "failed"


class Alert(StrictModel):
    service: str = Field(min_length=1)
    environment: str = Field(min_length=1)
    cluster: str = Field(min_length=1)
    namespace: str | None = Field(default=None, min_length=1)
    workload: str | None = Field(default=None, min_length=1)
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
```

```python
# src/rca_agent/ports/sources.py
from typing import Any


class SourceSearchResult(StrictModel):
    evidence: list[Evidence] = Field(default_factory=list)
    query: dict[str, Any] = Field(default_factory=dict)


class CodeGraphSnapshot(StrictModel):
    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)
    query: dict[str, Any] = Field(default_factory=dict)


class EvidenceSource(Protocol):
    name: str

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult: ...


@dataclass(frozen=True, slots=True)
class EvidenceSourceBundle:
    metrics: EvidenceSource
    logs: EvidenceSource
    traces: EvidenceSource
    changes: EvidenceSource
    verifications: EvidenceSource
    code_graph: CodeGraphSource
    additional: Mapping[str, EvidenceSource] = field(default_factory=dict)
```

Make `InMemoryEvidenceSources` inherit `EvidenceSourceBundle`. Update `InMemorySource.search()` to return `SourceSearchResult(evidence=records, query={"service": alert.service, "start": window.start.isoformat(), "end": window.end.isoformat()})`, and make `InMemoryCodeGraphSource.load()` populate `CodeGraphSnapshot.query`. Add `additional_sources: Mapping[str, EvidenceSource] | None = None` to `IncidentOrchestrator.__init__()`, reject keys that collide with the five standard names, and merge the remaining sources into `_sources`. Update `_collect_sources()` to read `result.evidence`, store `result.query` in `SourceCallAudit`, and update `_load_graph()` to audit `snapshot.query`. Mark the final investigation `PARTIAL` when `source_errors` is non-empty but a report exists.

- [ ] **Step 4: Add audit and partial-status assertions, then run the affected suite**

```python
# tests/application/test_orchestrator.py
assert investigation.status == InvestigationStatus.PARTIAL
metrics_audit = next(a for a in investigation.source_audits if a.source == "metrics")
assert metrics_audit.query["service"] == scenario.alert.service
assert "token" not in metrics_audit.query
```

Run: `uv run pytest tests/domain tests/application tests/adapters -q`

Expected: PASS.

- [ ] **Step 5: Run quality gates and commit**

Run: `uv lock && uv run ruff check . && uv run ruff format --check . && uv run mypy src && uv run pytest -q`

Expected: all commands PASS and the existing 36 tests remain green after assertion updates.

```bash
git add pyproject.toml uv.lock src/rca_agent/domain/models.py src/rca_agent/ports/sources.py src/rca_agent/adapters/memory.py src/rca_agent/application/orchestrator.py tests/domain/test_models.py tests/application/test_orchestrator.py
git commit -m "refactor: normalize production source results"
```

### Task 2: Extract change diagnosis and generic reporting

**Files:**
- Create: `src/rca_agent/ports/diagnostics.py`
- Create: `src/rca_agent/diagnostics/__init__.py`
- Create: `src/rca_agent/diagnostics/change.py`
- Create: `src/rca_agent/application/reporting.py`
- Create: `tests/diagnostics/test_change.py`
- Create: `tests/application/test_reporting.py`
- Modify: `src/rca_agent/domain/models.py`
- Modify: `src/rca_agent/application/orchestrator.py`
- Modify: `tests/e2e/test_wallet_nacos_incident.py`

**Interfaces:**
- Produces: `DiagnosticContext(alert, evidence, graph, log_clusters, now)`.
- Produces: `DiagnosticResult(candidates, derived_evidence, links)`.
- Produces: `DiagnosticPack.analyze(context) -> DiagnosticResult`.
- Produces: `ReportBuilder.build(investigation) -> IncidentReport`.

- [ ] **Step 1: Write tests proving diagnostics and reporting are not scenario-specific**

```python
# tests/application/test_reporting.py
def test_report_uses_candidate_description_instead_of_wallet_nacos_copy() -> None:
    investigation = completed_investigation(
        service="checkout-service",
        candidate_description="Release checkout:v42 introduced invalid routing configuration.",
    )

    report = ReportBuilder(clock=_clock).build(investigation)

    assert report.root_cause == "Release checkout:v42 introduced invalid routing configuration."
    assert "wallet" not in report.root_cause.lower()
    assert "Nacos" not in report.root_cause
```

```python
# tests/diagnostics/test_change.py
def test_change_pack_requires_matching_release_and_failure_path() -> None:
    result = ChangeDiagnosticPack().analyze(release_context())

    assert result.candidates[0].category == "release"
    assert result.candidates[0].id == "candidate:release:deployment:payments/checkout-api:42"
    assert result.derived_evidence[0].kind == EvidenceKind.CODE
```

- [ ] **Step 2: Run the new tests and verify they fail**

Run: `uv run pytest tests/diagnostics/test_change.py tests/application/test_reporting.py -q`

Expected: FAIL because the diagnostic protocol, pack, and generic builder do not exist.

- [ ] **Step 3: Define the diagnostic contracts and candidate remediation fields**

```python
# src/rca_agent/ports/diagnostics.py
from datetime import datetime
from typing import Protocol

from pydantic import ConfigDict, Field

from rca_agent.analysis.graph import DirectedGraph
from rca_agent.analysis.logs import LogCluster
from rca_agent.domain.models import Alert, Evidence, EvidenceLink, RootCauseCandidate, StrictModel


class DiagnosticContext(StrictModel):
    model_config = ConfigDict(extra="forbid", arbitrary_types_allowed=True)

    alert: Alert
    evidence: list[Evidence] = Field(default_factory=list)
    graph: DirectedGraph
    log_clusters: list[LogCluster] = Field(default_factory=list)
    now: datetime


class DiagnosticResult(StrictModel):
    candidates: list[RootCauseCandidate] = Field(default_factory=list)
    derived_evidence: list[Evidence] = Field(default_factory=list)
    links: list[EvidenceLink] = Field(default_factory=list)


class DiagnosticPack(Protocol):
    id: str

    def analyze(self, context: DiagnosticContext) -> DiagnosticResult: ...
```

```python
# src/rca_agent/domain/models.py — add to RootCauseCandidate
recommendations: list[str] = Field(default_factory=list)
causal_chain: list[str] = Field(default_factory=list)
```

- [ ] **Step 4: Move the existing candidate logic and implement generic reporting**

Move `_configuration_candidate()` and `_derived_code_links()` into `ChangeDiagnosticPack.analyze()`. Preserve the existing configuration path and add a release path that requires `change_type="release"`, a stable `change_id`, a graph path from `change:{change_id}` to the affected API, matching runtime evidence, and recovery verification. Populate the candidate from evidence instead of fixed prose:

```python
change_type = str(change.attributes["change_type"])
change_id = str(change.attributes["change_id"])
candidate = RootCauseCandidate(
    id=f"candidate:{change_type}:{change_id}",
    category="configuration" if change_type == "config" else "release",
    title=(f"Configuration {config_key} introduced the observed failure"
           if change_type == "config"
           else f"Release {change.attributes['revision']} introduced the observed failure"),
    description=f"{change.summary} The change precedes the first matching runtime failure.",
    code_location=code_location,
    configuration_key=config_key if change_type == "config" else None,
    supporting_evidence_ids=supporting_ids,
    recommendations=[
        "Review and revert the identified change through the approved change process.",
        "Validate the changed artifact before the next release.",
        "Monitor the alert metric and affected instances after mitigation.",
    ],
    causal_chain=[change.summary, representative.summary, code_evidence.summary],
)
```

```python
# src/rca_agent/application/reporting.py
class ReportBuilder:
    def __init__(self, *, clock: Callable[[], datetime]) -> None:
        self._clock = clock

    def build(self, investigation: Investigation) -> IncidentReport:
        if not investigation.candidates:
            return self._inconclusive(investigation)
        primary = investigation.candidates[0]
        evidence_by_id = {item.id: item for item in investigation.evidence}
        key_ids = list(dict.fromkeys([
            *primary.supporting_evidence_ids,
            *primary.verification_ids,
            *primary.contradiction_ids,
        ]))
        return IncidentReport(
            investigation_id=investigation.id,
            status=primary.status,
            root_cause=(primary.description if primary.status == CandidateStatus.CONFIRMED
                        else "当前证据不足，无法确认唯一根因。"),
            code_location=primary.code_location,
            configuration_key=primary.configuration_key,
            causal_chain=primary.causal_chain,
            key_evidence=[evidence_by_id[item_id] for item_id in key_ids if item_id in evidence_by_id],
            impact={
                "service": investigation.alert.service,
                "api": investigation.alert.affected_api,
                "instances": investigation.alert.instances,
                "environment": investigation.alert.environment,
            },
            recommendations=primary.recommendations,
            candidates=investigation.candidates,
            confidence=primary.confidence,
            data_gaps=[f"{error.source}: {error.message}" for error in investigation.source_errors],
            generated_at=self._clock(),
            audit={"read_only": True, "source_calls": [a.model_dump(mode="json") for a in investigation.source_audits]},
        )

    def _inconclusive(self, investigation: Investigation) -> IncidentReport:
        return IncidentReport(
            investigation_id=investigation.id,
            status=CandidateStatus.NEEDS_VERIFICATION,
            root_cause="当前证据不足，无法确认唯一根因。",
            causal_chain=[],
            key_evidence=investigation.evidence,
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
            audit={
                "read_only": True,
                "source_calls": [a.model_dump(mode="json") for a in investigation.source_audits],
            },
        )
```

Inject `diagnostic_packs: Sequence[DiagnosticPack]` and `report_builder: ReportBuilder` into `IncidentOrchestrator`. Run each pack, merge derived evidence and links, verify and score each returned candidate, then call the report builder after assigning evidence and candidates to the investigation.

- [ ] **Step 5: Run regression tests and commit**

Run: `uv run pytest tests/diagnostics tests/application tests/e2e -q`

Expected: PASS; the wallet demo remains confirmed, while generic reporting contains no hard-coded wallet text outside scenario fixtures.

Run: `rg -n 'Nacos configuration changed|wallet routing YAML became invalid|wallet redeem requests' src/rca_agent`

Expected: no matches.

```bash
git add src/rca_agent/domain/models.py src/rca_agent/ports/diagnostics.py src/rca_agent/diagnostics src/rca_agent/application/orchestrator.py src/rca_agent/application/reporting.py tests/diagnostics tests/application/test_reporting.py tests/e2e/test_wallet_nacos_incident.py
git commit -m "refactor: make diagnosis and reporting reusable"
```

### Task 3: Add PostgreSQL investigation persistence and migrations

**Files:**
- Create: `src/rca_agent/adapters/postgres/__init__.py`
- Create: `src/rca_agent/adapters/postgres/database.py`
- Create: `src/rca_agent/adapters/postgres/tables.py`
- Create: `src/rca_agent/adapters/postgres/repositories.py`
- Create: `alembic.ini`
- Create: `migrations/env.py`
- Create: `migrations/script.py.mako`
- Create: `migrations/versions/0001_replay_storage.py`
- Create: `tests/adapters/postgres/test_investigations.py`

**Interfaces:**
- Produces: `Database.create(database_url) -> Database` with `session_factory`.
- Produces: `SqlInvestigationRepository.save()` and `.get()` implementing `InvestigationRepository`.
- Migration creates `investigations` and `investigation_jobs` tables; Task 4 supplies job behavior.

- [ ] **Step 1: Write repository round-trip and overwrite tests**

```python
# tests/adapters/postgres/test_investigations.py
@pytest.mark.asyncio
async def test_sql_repository_round_trips_complete_investigation(database: Database) -> None:
    repository = SqlInvestigationRepository(database.session_factory)
    investigation = sample_investigation()

    await repository.save(investigation)
    loaded = await repository.get(investigation.id)

    assert loaded == investigation
    assert loaded is not investigation


@pytest.mark.asyncio
async def test_sql_repository_upserts_new_status_and_payload(database: Database) -> None:
    repository = SqlInvestigationRepository(database.session_factory)
    investigation = sample_investigation()
    await repository.save(investigation)

    updated = investigation.model_copy(update={"status": InvestigationStatus.COMPLETED})
    await repository.save(updated)

    assert (await repository.get(investigation.id)).status == InvestigationStatus.COMPLETED
```

- [ ] **Step 2: Run the repository test and verify it fails**

Run: `uv run pytest tests/adapters/postgres/test_investigations.py -q`

Expected: FAIL because PostgreSQL adapter modules do not exist.

- [ ] **Step 3: Define database and tables**

```python
# src/rca_agent/adapters/postgres/database.py
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine


@dataclass(frozen=True, slots=True)
class Database:
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]

    @classmethod
    def create(cls, database_url: str) -> "Database":
        engine = create_async_engine(database_url, pool_pre_ping=True)
        return cls(engine=engine, session_factory=async_sessionmaker(engine, expire_on_commit=False))
```

```python
# src/rca_agent/adapters/postgres/tables.py
from sqlalchemy import DateTime, Integer, MetaData, String, Table, Column, JSON
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()
json_payload = JSON().with_variant(JSONB(), "postgresql")

investigations = Table(
    "investigations",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("status", String(32), nullable=False, index=True),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
    Column("payload", json_payload, nullable=False),
)

investigation_jobs = Table(
    "investigation_jobs",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("investigation_id", String(36), nullable=False, unique=True, index=True),
    Column("status", String(32), nullable=False, index=True),
    Column("attempts", Integer, nullable=False, default=0),
    Column("lease_owner", String(128), nullable=True),
    Column("leased_until", DateTime(timezone=True), nullable=True),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("updated_at", DateTime(timezone=True), nullable=False),
    Column("payload", json_payload, nullable=False),
    Column("last_error", String(1000), nullable=True),
)
```

- [ ] **Step 4: Implement the repository and migration**

```python
# src/rca_agent/adapters/postgres/repositories.py
class SqlInvestigationRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = session_factory

    async def save(self, investigation: Investigation) -> None:
        async with self._sessions.begin() as session:
            existing = await session.scalar(
                select(investigations.c.id).where(investigations.c.id == str(investigation.id))
            )
            if existing is None:
                await session.execute(insert(investigations).values(
                    id=str(investigation.id),
                    status=investigation.status.value,
                    created_at=investigation.created_at,
                    updated_at=investigation.updated_at,
                    payload=investigation.model_dump(mode="json"),
                ))
            else:
                await session.execute(
                    update(investigations)
                    .where(investigations.c.id == str(investigation.id))
                    .values(
                        status=investigation.status.value,
                        updated_at=investigation.updated_at,
                        payload=investigation.model_dump(mode="json"),
                    )
                )

    async def get(self, investigation_id: UUID) -> Investigation | None:
        async with self._sessions() as session:
            payload = await session.scalar(select(investigations.c.payload).where(investigations.c.id == str(investigation_id)))
        return Investigation.model_validate(payload) if payload is not None else None
```

The repository stays dialect-neutral for SQLite tests and PostgreSQL production. Implement the first migration with the exact schema already defined in `tables.py`:

```python
# migrations/versions/0001_replay_storage.py
revision = "0001"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "investigations",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    )
    op.create_index("ix_investigations_status", "investigations", ["status"])
    op.create_table(
        "investigation_jobs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("investigation_id", sa.String(length=36), nullable=False, unique=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("lease_owner", sa.String(length=128), nullable=True),
        sa.Column("leased_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("last_error", sa.String(length=1000), nullable=True),
    )
    op.create_index("ix_investigation_jobs_status", "investigation_jobs", ["status"])
    op.create_index("ix_investigation_jobs_investigation_id", "investigation_jobs", ["investigation_id"])


def downgrade() -> None:
    op.drop_table("investigation_jobs")
    op.drop_table("investigations")
```

- [ ] **Step 5: Verify migration shape, run tests, and commit**

Run: `RCA_DATABASE_URL='postgresql+asyncpg://user:pass@localhost/rca_agent' uv run alembic upgrade head --sql > /tmp/rca-0001.sql && uv run pytest tests/adapters/postgres/test_investigations.py -q`

Expected: migration reaches `0001`, and both repository tests PASS against `RCA_TEST_DATABASE_URL` when set. The test fixture uses `sqlite+aiosqlite:///:memory:` when the variable is absent and creates `metadata` directly.

```bash
git add alembic.ini migrations src/rca_agent/adapters/postgres tests/adapters/postgres
git commit -m "feat: persist investigations in PostgreSQL"
```

### Task 4: Implement durable investigation jobs and a recoverable worker

**Files:**
- Create: `src/rca_agent/domain/jobs.py`
- Create: `src/rca_agent/ports/jobs.py`
- Create: `src/rca_agent/application/worker.py`
- Create: `tests/application/test_worker.py`
- Create: `tests/adapters/postgres/test_jobs.py`
- Modify: `src/rca_agent/adapters/postgres/repositories.py`
- Modify: `src/rca_agent/application/orchestrator.py`
- Modify: `src/rca_agent/application/service.py`
- Modify: `tests/application/test_orchestrator.py`
- Modify: `tests/application/test_service.py`

**Interfaces:**
- Produces: `InvestigationJob`, `JobStatus`, and `JobPayload`.
- Produces: `InvestigationJobQueue.enqueue()`, `.claim()`, `.complete()`, and `.fail()`.
- Produces: `InvestigationWorker.run_once(worker_id) -> bool`.
- Changes: `IncidentOrchestrator.investigate(investigation: Investigation) -> Investigation` preserves the pre-created ID.

- [ ] **Step 1: Write failing queue lease and worker recovery tests**

```python
# tests/adapters/postgres/test_jobs.py
@pytest.mark.asyncio
async def test_expired_job_can_be_reclaimed_without_creating_a_second_job(queue, clock) -> None:
    job = queued_job(clock())
    await queue.enqueue(job)
    first = await queue.claim("worker-a", clock(), timedelta(seconds=30))
    reclaimed = await queue.claim("worker-b", clock() + timedelta(seconds=31), timedelta(seconds=30))

    assert first.id == reclaimed.id == job.id
    assert reclaimed.attempts == 2
    assert reclaimed.lease_owner == "worker-b"
```

```python
# tests/application/test_worker.py
@pytest.mark.asyncio
async def test_worker_persists_completed_investigation_then_acknowledges_job() -> None:
    worker, repository, queue, pending = worker_fixture()

    assert await worker.run_once("worker-1") is True

    saved = await repository.get(pending.id)
    assert saved.status == InvestigationStatus.COMPLETED
    assert (await queue.get_for_investigation(pending.id)).status == JobStatus.COMPLETED
```

- [ ] **Step 2: Run focused tests and verify they fail**

Run: `uv run pytest tests/adapters/postgres/test_jobs.py tests/application/test_worker.py -q`

Expected: FAIL because job models, queue, and worker do not exist.

- [ ] **Step 3: Define job models and queue protocol**

```python
# src/rca_agent/domain/jobs.py
class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class JobPayload(StrictModel):
    scenario_id: str | None = None
    use_real_sources: bool = False


class InvestigationJob(StrictModel):
    id: UUID = Field(default_factory=uuid4)
    investigation_id: UUID
    status: JobStatus = JobStatus.QUEUED
    payload: JobPayload
    attempts: int = Field(default=0, ge=0)
    lease_owner: str | None = None
    leased_until: datetime | None = None
    created_at: datetime
    updated_at: datetime
    last_error: str | None = None
```

```python
# src/rca_agent/ports/jobs.py
class InvestigationJobQueue(Protocol):
    async def enqueue(self, job: InvestigationJob) -> None: ...
    async def claim(self, worker_id: str, now: datetime, lease: timedelta) -> InvestigationJob | None: ...
    async def complete(self, job_id: UUID, now: datetime) -> None: ...
    async def fail(self, job_id: UUID, now: datetime, message: str, retry: bool) -> None: ...
    async def get_for_investigation(self, investigation_id: UUID) -> InvestigationJob | None: ...
```

- [ ] **Step 4: Implement lease queue, worker, and ID-preserving orchestration**

`SqlInvestigationJobQueue.claim()` must select the oldest queued job or an expired running job using `FOR UPDATE SKIP LOCKED` on PostgreSQL, update `status`, `lease_owner`, `leased_until`, `attempts`, and return the updated model in one transaction. On SQLite tests, omit `SKIP LOCKED` but retain the same transaction boundary.

```python
# src/rca_agent/adapters/postgres/repositories.py
class SqlInvestigationJobQueue:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = session_factory

    async def claim(
        self,
        worker_id: str,
        now: datetime,
        lease: timedelta,
    ) -> InvestigationJob | None:
        available = or_(
            investigation_jobs.c.status == JobStatus.QUEUED.value,
            and_(
                investigation_jobs.c.status == JobStatus.RUNNING.value,
                investigation_jobs.c.leased_until < now,
            ),
        )
        async with self._sessions.begin() as session:
            row = (
                await session.execute(
                    select(investigation_jobs)
                    .where(available)
                    .order_by(investigation_jobs.c.created_at)
                    .limit(1)
                    .with_for_update(skip_locked=True)
                )
            ).mappings().first()
            if row is None:
                return None
            leased_until = now + lease
            attempts = int(row["attempts"]) + 1
            await session.execute(
                update(investigation_jobs)
                .where(investigation_jobs.c.id == row["id"])
                .values(
                    status=JobStatus.RUNNING.value,
                    attempts=attempts,
                    lease_owner=worker_id,
                    leased_until=leased_until,
                    updated_at=now,
                )
            )
            return InvestigationJob(
                id=UUID(row["id"]),
                investigation_id=UUID(row["investigation_id"]),
                status=JobStatus.RUNNING,
                payload=JobPayload.model_validate(row["payload"]),
                attempts=attempts,
                lease_owner=worker_id,
                leased_until=leased_until,
                created_at=row["created_at"],
                updated_at=now,
                last_error=row["last_error"],
            )
```

```python
# src/rca_agent/application/worker.py
class InvestigationRunner(Protocol):
    async def run(self, investigation: Investigation, payload: JobPayload) -> Investigation: ...


class InvestigationWorker:
    def __init__(self, *, jobs: InvestigationJobQueue, investigations: InvestigationRepository,
                 runner: InvestigationRunner, clock: Callable[[], datetime], lease: timedelta) -> None:
        self._jobs = jobs
        self._investigations = investigations
        self._runner = runner
        self._clock = clock
        self._lease = lease

    async def run_once(self, worker_id: str) -> bool:
        job = await self._jobs.claim(worker_id, self._clock(), self._lease)
        if job is None:
            return False
        investigation = await self._investigations.get(job.investigation_id)
        if investigation is None:
            await self._jobs.fail(job.id, self._clock(), "investigation not found", retry=False)
            return True
        try:
            result = await self._runner.run(investigation, job.payload)
            await self._investigations.save(result)
            await self._jobs.complete(job.id, self._clock())
        except Exception as exc:
            await self._jobs.fail(job.id, self._clock(), str(exc)[:1000], retry=job.attempts < 3)
        return True
```

Refactor `IncidentOrchestrator.investigate()` to accept a pending `Investigation`, deep-copy it, set it running, and preserve `id` and `created_at`. `InvestigationService.create()` now resolves the alert, saves a pending investigation, enqueues exactly one job, and returns the pending copy.

- [ ] **Step 5: Run concurrency/recovery tests and commit**

Run: `uv run pytest tests/adapters/postgres/test_jobs.py tests/application/test_worker.py tests/application -q`

Expected: PASS; claiming twice before lease expiry returns no second job, and an expired job is reclaimed with the same IDs.

```bash
git add src/rca_agent/domain/jobs.py src/rca_agent/ports/jobs.py src/rca_agent/adapters/postgres/repositories.py src/rca_agent/application/orchestrator.py src/rca_agent/application/service.py src/rca_agent/application/worker.py tests/adapters/postgres/test_jobs.py tests/application
git commit -m "feat: run investigations through durable jobs"
```

### Task 5: Expose asynchronous API composition and worker entry point

**Files:**
- Create: `src/rca_agent/application/container.py`
- Create: `src/rca_agent/worker_main.py`
- Modify: `src/rca_agent/api/app.py`
- Modify: `src/rca_agent/main.py`
- Modify: `tests/api/test_api.py`
- Create: `tests/application/test_container.py`

**Interfaces:**
- Produces: `ApplicationContainer` holding service, repositories, queue, and worker.
- Produces: `create_app(container: ApplicationContainer | None = None) -> FastAPI`.
- API creation returns HTTP 202 with a pending investigation; GET remains the polling contract.
- Produces: `python -m rca_agent.worker_main` continuous worker process.

- [ ] **Step 1: Write failing API and container tests**

```python
# tests/api/test_api.py
def test_create_returns_pending_and_worker_completes(client_and_container) -> None:
    client, container = client_and_container
    created = client.post("/api/v1/investigations", json={"scenario_id": "wallet-nacos-timeout"})

    assert created.status_code == 202
    assert created.json()["status"] == "pending"
    investigation_id = created.json()["id"]

    anyio.run(container.worker.run_once, "api-test-worker")
    loaded = client.get(f"/api/v1/investigations/{investigation_id}")
    assert loaded.json()["status"] == "completed"
```

- [ ] **Step 2: Run the API test and verify it fails**

Run: `uv run pytest tests/api/test_api.py::test_create_returns_pending_and_worker_completes -q`

Expected: FAIL because creation still returns 201 and no container worker is exposed.

- [ ] **Step 3: Add dependency-injected application composition**

```python
# src/rca_agent/application/container.py
@dataclass(frozen=True, slots=True)
class ApplicationContainer:
    investigation_service: InvestigationService
    investigation_repository: InvestigationRepository
    job_queue: InvestigationJobQueue
    worker: InvestigationWorker
    registry: ScenarioRegistry


class ScenarioInvestigationRunner:
    def __init__(self, *, registry: ScenarioRegistry, clock: Callable[[], datetime]) -> None:
        self._registry = registry
        self._clock = clock

    async def run(self, investigation: Investigation, payload: JobPayload) -> Investigation:
        scenario = self._registry.get(payload.scenario_id or "wallet-nacos-timeout")
        sources = InMemoryEvidenceSources.from_scenario(scenario)
        orchestrator = IncidentOrchestrator(
            metrics=sources.metrics,
            logs=sources.logs,
            traces=sources.traces,
            changes=sources.changes,
            verifications=sources.verifications,
            code_graph=sources.code_graph,
            diagnostic_packs=[ChangeDiagnosticPack()],
            report_builder=ReportBuilder(clock=self._clock),
            clock=self._clock,
        )
        return await orchestrator.investigate(investigation)


def build_in_memory_container(clock: Callable[[], datetime]) -> ApplicationContainer:
    repository = InMemoryInvestigationRepository()
    jobs = InMemoryInvestigationJobQueue()
    registry = ScenarioRegistry.default()
    runner = ScenarioInvestigationRunner(registry=registry, clock=clock)
    worker = InvestigationWorker(jobs=jobs, investigations=repository, runner=runner,
                                 clock=clock, lease=timedelta(minutes=5))
    service = InvestigationService(registry=registry, repository=repository,
                                   jobs=jobs, clock=clock)
    return ApplicationContainer(service, repository, jobs, worker, registry)
```

Add `InMemoryInvestigationJobQueue` beside the existing memory repository so API unit tests do not require PostgreSQL.

- [ ] **Step 4: Update API status and add worker loop**

```python
# src/rca_agent/api/app.py
def create_app(container: ApplicationContainer | None = None) -> FastAPI:
    container = container or build_in_memory_container(lambda: datetime.now(UTC))
    app = FastAPI(
        title="Evidence-Driven RCA Agent",
        version="0.2.0",
        description="Durable, deterministic, and auditable root-cause investigations.",
    )
    app.state.container = container

    @app.post("/api/v1/investigations", response_model=Investigation,
              status_code=status.HTTP_202_ACCEPTED)
    async def create_investigation(payload: CreateInvestigationRequest) -> Investigation:
        return await container.investigation_service.create(
            scenario_id=payload.scenario_id,
            alert=payload.alert,
            use_real_sources=payload.alert is not None,
        )
```

```python
# src/rca_agent/worker_main.py
async def run_worker(container: ApplicationContainer, worker_id: str) -> None:
    while True:
        worked = await container.worker.run_once(worker_id)
        if not worked:
            await asyncio.sleep(1.0)


def main() -> None:
    container = build_in_memory_container(lambda: datetime.now(UTC))
    asyncio.run(run_worker(container, socket.gethostname()))


if __name__ == "__main__":
    main()
```

Task 12 replaces the in-memory composition in `main()` with `build_production_container(RuntimeSettings.from_env())` in the same commit that defines production composition.

- [ ] **Step 5: Run API regression tests and commit**

Run: `uv run pytest tests/api tests/application/test_container.py -q`

Expected: PASS; create is 202/pending, worker completion is observable by GET, and report returns 409 until complete.

```bash
git add src/rca_agent/application/container.py src/rca_agent/adapters/memory.py src/rca_agent/api/app.py src/rca_agent/main.py src/rca_agent/worker_main.py tests/api/test_api.py tests/application/test_container.py
git commit -m "feat: expose asynchronous investigation lifecycle"
```

### Task 6: Add runtime settings and bounded HTTP transport

**Files:**
- Create: `src/rca_agent/config.py`
- Create: `src/rca_agent/adapters/http.py`
- Create: `tests/test_config.py`
- Create: `tests/adapters/test_http.py`

**Interfaces:**
- Produces: `RuntimeSettings.from_env()` with required real-source variables.
- Produces: `HttpEndpoint(base_url, bearer_token, timeout_seconds, verify_tls)`.
- Produces: `JsonHttpClient.request_json(method, path, params, json) -> HttpResult`.
- Sanitized query metadata never includes authorization headers or bearer tokens.

- [ ] **Step 1: Write failing settings, timeout, and redaction tests**

```python
# tests/test_config.py
def test_settings_require_all_real_replay_endpoints(monkeypatch) -> None:
    set_required_environment(monkeypatch)
    settings = RuntimeSettings.from_env()

    assert settings.database_url.startswith("postgresql+asyncpg://")
    assert settings.prometheus.base_url == "https://prometheus.internal"
    assert settings.default_namespace == "payments"
```

```python
# tests/adapters/test_http.py
@pytest.mark.asyncio
async def test_http_client_sends_token_but_audit_metadata_redacts_it() -> None:
    transport = RecordingTransport(response={"status": "success"})
    client = JsonHttpClient(endpoint(token="top-secret"), transport=transport)

    result = await client.request_json("GET", "/api/v1/query", params={"query": "up"})

    assert result.payload == {"status": "success"}
    assert transport.request.headers["authorization"] == "Bearer top-secret"
    assert result.audit == {"method": "GET", "path": "/api/v1/query", "params": {"query": "up"}}
```

- [ ] **Step 2: Run focused tests and verify they fail**

Run: `uv run pytest tests/test_config.py tests/adapters/test_http.py -q`

Expected: FAIL because settings and HTTP transport do not exist.

- [ ] **Step 3: Implement explicit environment-backed settings**

```python
# src/rca_agent/config.py
class HttpEndpoint(StrictModel):
    base_url: str
    bearer_token: SecretStr | None = None
    timeout_seconds: float = Field(default=10.0, gt=0, le=60)
    verify_tls: bool = True


class RuntimeSettings(StrictModel):
    database_url: str
    prometheus: HttpEndpoint
    elastic: HttpEndpoint
    tempo: HttpEndpoint
    kubernetes: HttpEndpoint
    elastic_index: str
    default_namespace: str
    code_graph_path: Path

    @classmethod
    def from_env(cls) -> "RuntimeSettings":
        return cls(
            database_url=_required("RCA_DATABASE_URL"),
            prometheus=_endpoint("RCA_PROMETHEUS"),
            elastic=_endpoint("RCA_ELASTIC"),
            tempo=_endpoint("RCA_TEMPO"),
            kubernetes=_endpoint("RCA_KUBERNETES"),
            elastic_index=_required("RCA_ELASTIC_INDEX"),
            default_namespace=_required("RCA_DEFAULT_NAMESPACE"),
            code_graph_path=Path(_required("RCA_CODE_GRAPH_PATH")),
        )


def _required(name: str) -> str:
    value = os.getenv(name)
    if value is None or not value.strip():
        raise ValueError(f"required environment variable is missing: {name}")
    return value.strip()


def _endpoint(prefix: str) -> HttpEndpoint:
    token = os.getenv(f"{prefix}_TOKEN")
    verify_tls = os.getenv(f"{prefix}_VERIFY_TLS", "true").lower() not in {"0", "false", "no"}
    return HttpEndpoint(
        base_url=_required(f"{prefix}_URL"),
        bearer_token=SecretStr(token) if token else None,
        timeout_seconds=float(os.getenv(f"{prefix}_TIMEOUT_SECONDS", "10")),
        verify_tls=verify_tls,
    )
```

Never include `SecretStr` values in validation messages.

- [ ] **Step 4: Implement bounded JSON transport**

```python
# src/rca_agent/adapters/http.py
class HttpResult(NamedTuple):
    payload: dict[str, Any]
    audit: dict[str, Any]


class JsonHttpClient:
    def __init__(self, endpoint: HttpEndpoint, *, transport: httpx.AsyncBaseTransport | None = None) -> None:
        headers = {}
        if endpoint.bearer_token is not None:
            headers["Authorization"] = f"Bearer {endpoint.bearer_token.get_secret_value()}"
        self._client = httpx.AsyncClient(
            base_url=endpoint.base_url,
            headers=headers,
            timeout=endpoint.timeout_seconds,
            verify=endpoint.verify_tls,
            transport=transport,
        )

    async def request_json(self, method: str, path: str, *, params: Mapping[str, Any] | None = None,
                           json: Mapping[str, Any] | None = None) -> HttpResult:
        response = await self._client.request(method, path, params=params, json=json)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError("source response must be a JSON object")
        return HttpResult(payload=payload, audit={
            "method": method,
            "path": path,
            "params": _redact(dict(params or {})),
        })

    async def close(self) -> None:
        await self._client.aclose()


SENSITIVE_KEYS = {"authorization", "token", "password", "secret", "cookie", "api_key"}


def _redact(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            key: "[REDACTED]" if key.lower() in SENSITIVE_KEYS else _redact(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_redact(item) for item in value]
    return value
```

Convert HTTP errors into a source exception containing the status code and at most 500 characters from a redacted response body; do not include request headers.

- [ ] **Step 5: Run tests and commit**

Run: `uv run pytest tests/test_config.py tests/adapters/test_http.py -q && uv run mypy src`

Expected: PASS.

```bash
git add src/rca_agent/config.py src/rca_agent/adapters/http.py tests/test_config.py tests/adapters/test_http.py
git commit -m "feat: add bounded source HTTP transport"
```

### Task 7: Implement the Prometheus metrics adapter

**Files:**
- Create: `src/rca_agent/adapters/prometheus.py`
- Create: `tests/adapters/test_prometheus.py`
- Create: `tests/fixtures/real_replay/prometheus_error_rate.json`

**Interfaces:**
- Produces: `PrometheusMetricsSource.search(alert, window) -> SourceSearchResult`.
- Query template receives only validated `service`, `namespace`, and `workload` values.
- Each returned time series becomes one bounded metric evidence record using its peak value in the window.

- [ ] **Step 1: Add a recorded response and failing mapping test**

```python
# tests/adapters/test_prometheus.py
@pytest.mark.asyncio
async def test_prometheus_maps_peak_error_rate_to_metric_evidence() -> None:
    source = PrometheusMetricsSource(
        client=fixture_client("prometheus_error_rate.json"),
        query_template='sum(rate(http_server_requests_seconds_count{service="$service",status=~"5.."}[5m]))',
    )

    result = await source.search(checkout_alert(), replay_window())

    assert result.query["source"] == "prometheus"
    assert result.evidence[0].kind == EvidenceKind.METRIC
    assert result.evidence[0].attributes["metric"] == "http_server_error_rate"
    assert result.evidence[0].attributes["value"] == 12.5
    assert result.evidence[0].reference.startswith("prometheus://")
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `uv run pytest tests/adapters/test_prometheus.py -q`

Expected: FAIL because the adapter does not exist.

- [ ] **Step 3: Implement safe template rendering and mapping**

```python
# src/rca_agent/adapters/prometheus.py
class PrometheusMetricsSource:
    name = "metrics"

    def __init__(self, client: JsonHttpClient, query_template: str) -> None:
        self._client = client
        self._query_template = query_template

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        query = render_query(self._query_template, alert)
        response = await self._client.request_json("GET", "/api/v1/query_range", params={
            "query": query,
            "start": window.start.timestamp(),
            "end": window.end.timestamp(),
            "step": "30s",
        })
        if response.payload.get("status") != "success":
            raise ValueError("Prometheus query did not succeed")
        evidence = [_series_to_evidence(alert, query, series) for series in response.payload["data"]["result"]]
        return SourceSearchResult(evidence=evidence, query={"source": "prometheus", **response.audit})
```

`render_query()` accepts only `$service`, `$namespace`, and `$workload`; reject unknown placeholders and values outside `[A-Za-z0-9_.:/-]`. `_series_to_evidence()` chooses the maximum numeric sample, uses its timestamp as `occurred_at`, records labels, peak value, metric name, and query hash, and never copies more than 20 samples into attributes.

- [ ] **Step 4: Add malformed-response, empty-result, and escaping tests**

```python
@pytest.mark.asyncio
async def test_prometheus_empty_result_is_successful_empty_evidence() -> None:
    source = source_for({"status": "success", "data": {"resultType": "matrix", "result": []}})
    result = await source.search(checkout_alert(), replay_window())
    assert result.evidence == []


def test_prometheus_rejects_unsafe_service_label() -> None:
    with pytest.raises(ValueError, match="unsafe label value"):
        render_query("up{service=\"$service\"}", checkout_alert(service='x\"} or vector(1)'))
```

Run: `uv run pytest tests/adapters/test_prometheus.py -q`

Expected: PASS.

- [ ] **Step 5: Run quality gates and commit**

Run: `uv run ruff check src/rca_agent/adapters/prometheus.py tests/adapters/test_prometheus.py && uv run mypy src`

Expected: PASS.

```bash
git add src/rca_agent/adapters/prometheus.py tests/adapters/test_prometheus.py tests/fixtures/real_replay/prometheus_error_rate.json
git commit -m "feat: collect Prometheus metric evidence"
```

### Task 8: Implement the Elastic log adapter with bounded samples

**Files:**
- Create: `src/rca_agent/adapters/elastic.py`
- Create: `tests/adapters/test_elastic.py`
- Create: `tests/fixtures/real_replay/elastic_errors.json`

**Interfaces:**
- Produces: `ElasticLogSource.search(alert, window) -> SourceSearchResult`.
- Maximum returned log records is configurable but hard-capped at 200.
- Evidence keeps parsed fields and a bounded message; secrets are redacted before persistence.

- [ ] **Step 1: Add a recorded response and failing mapping/redaction test**

```python
# tests/adapters/test_elastic.py
@pytest.mark.asyncio
async def test_elastic_maps_and_redacts_error_logs() -> None:
    source = ElasticLogSource(client=fixture_client("elastic_errors.json"), index="logs-*", limit=50)

    result = await source.search(checkout_alert(), replay_window())

    record = result.evidence[0]
    assert record.kind == EvidenceKind.LOG
    assert record.attributes["service"] == "checkout-service"
    assert "Bearer" not in record.summary
    assert "top-secret" not in record.model_dump_json()
    assert result.query["limit"] == 50
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `uv run pytest tests/adapters/test_elastic.py -q`

Expected: FAIL because the adapter does not exist.

- [ ] **Step 3: Implement the bool-filter query and hit mapping**

```python
# src/rca_agent/adapters/elastic.py
class ElasticLogSource:
    name = "logs"

    def __init__(self, client: JsonHttpClient, index: str, limit: int = 100) -> None:
        self._client = client
        self._index = index
        self._limit = min(max(limit, 1), 200)

    @property
    def limit(self) -> int:
        return self._limit

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        body = {
            "size": self._limit,
            "sort": [{"@timestamp": "asc"}],
            "query": {"bool": {"filter": [
                {"term": {"service.name.keyword": alert.service}},
                {"range": {"@timestamp": {"gte": window.start.isoformat(), "lte": window.end.isoformat()}}},
            ], "must": [{"match": {"log.level": "ERROR"}}]}},
        }
        response = await self._client.request_json("POST", f"/{self._index}/_search", json=body)
        hits = response.payload.get("hits", {}).get("hits", [])
        evidence = [_hit_to_evidence(hit) for hit in hits]
        return SourceSearchResult(evidence=evidence, query={
            "source": "elastic", "index": self._index, "limit": self._limit,
            "service": alert.service, "start": window.start.isoformat(), "end": window.end.isoformat(),
        })
```

`_hit_to_evidence()` supports ECS fields `@timestamp`, `message`, `service.name`, `trace.id`, `host.name`, `kubernetes.pod.name`, `error.type`, and `error.stack_trace`. Truncate message/stack fields to 8 KiB each and redact authorization headers, tokens, passwords, cookies, and configured patterns.

- [ ] **Step 4: Add empty, malformed timestamp, and 200-record cap tests**

```python
def test_elastic_caps_requested_limit() -> None:
    assert ElasticLogSource(client=fake_client(), index="logs-*", limit=500).limit == 200


@pytest.mark.asyncio
async def test_elastic_rejects_hit_without_timezone() -> None:
    with pytest.raises(ValueError, match="timezone"):
        await source_for_hit({"_id": "1", "_source": {"@timestamp": "2026-07-13T10:00:00", "message": "boom"}}).search(checkout_alert(), replay_window())
```

Run: `uv run pytest tests/adapters/test_elastic.py -q`

Expected: PASS.

- [ ] **Step 5: Run quality gates and commit**

Run: `uv run ruff check src/rca_agent/adapters/elastic.py tests/adapters/test_elastic.py && uv run mypy src`

Expected: PASS.

```bash
git add src/rca_agent/adapters/elastic.py tests/adapters/test_elastic.py tests/fixtures/real_replay/elastic_errors.json
git commit -m "feat: collect bounded Elastic log evidence"
```

### Task 9: Implement Tempo Trace search and error-span mapping

**Files:**
- Create: `src/rca_agent/adapters/tempo.py`
- Create: `tests/adapters/test_tempo.py`
- Create: `tests/fixtures/real_replay/tempo_search.json`
- Create: `tests/fixtures/real_replay/tempo_trace_error.json`

**Interfaces:**
- Produces: `TempoTraceSource.search(alert, window) -> SourceSearchResult`.
- Search is capped at 20 traces; detail fetch concurrency is capped at 5.
- One evidence record per trace identifies the first error span and retains the original trace reference.

- [ ] **Step 1: Add recorded responses and a failing first-error-span test**

```python
# tests/adapters/test_tempo.py
@pytest.mark.asyncio
async def test_tempo_identifies_first_error_span() -> None:
    source = TempoTraceSource(client=fixture_tempo_client(), limit=20, detail_concurrency=5)

    result = await source.search(checkout_alert(), replay_window())

    trace = result.evidence[0]
    assert trace.kind == EvidenceKind.TRACE
    assert trace.attributes["error"] is True
    assert trace.attributes["first_error_span"] == "checkout.validateConfig"
    assert trace.attributes["trace_id"] == "4bf92f3577b34da6a3ce929d0e0e4736"
    assert trace.reference.endswith("4bf92f3577b34da6a3ce929d0e0e4736")
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `uv run pytest tests/adapters/test_tempo.py -q`

Expected: FAIL because the adapter does not exist.

- [ ] **Step 3: Implement bounded search and detail retrieval**

```python
# src/rca_agent/adapters/tempo.py
class TempoTraceSource:
    name = "traces"

    def __init__(self, client: JsonHttpClient, limit: int = 20, detail_concurrency: int = 5) -> None:
        self._client = client
        self._limit = min(max(limit, 1), 20)
        self._semaphore = asyncio.Semaphore(min(max(detail_concurrency, 1), 5))

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        traceql = f'{{ resource.service.name = "{safe_traceql(alert.service)}" && status = error }}'
        search = await self._client.request_json("GET", "/api/search", params={
            "q": traceql, "start": int(window.start.timestamp()), "end": int(window.end.timestamp()),
            "limit": self._limit,
        })
        trace_ids = [item["traceID"] for item in search.payload.get("traces", [])[:self._limit]]
        evidence = await asyncio.gather(*(self._load_trace(trace_id) for trace_id in trace_ids))
        return SourceSearchResult(evidence=list(evidence), query={
            "source": "tempo", "service": alert.service,
            "start": window.start.isoformat(), "end": window.end.isoformat(), "limit": self._limit,
        })

    async def _load_trace(self, trace_id: str) -> Evidence:
        async with self._semaphore:
            result = await self._client.request_json("GET", f"/api/traces/{trace_id}")
        spans = flatten_otlp_spans(result.payload)
        first_error = min((span for span in spans if is_error(span)), key=span_start_ns)
        return trace_evidence(trace_id, first_error, spans)
```

`flatten_otlp_spans()` accepts Tempo's OTLP JSON `batches[].scopeSpans[].spans[]`; reject traces with no timezone-capable nanosecond start. Persist span names, service names, status, parent relationships, duration, and at most 50 span summaries, not full attributes.

- [ ] **Step 4: Add bounds and malformed-trace tests**

```python
@pytest.mark.asyncio
async def test_tempo_never_fetches_more_than_twenty_trace_details() -> None:
    client = counting_tempo_client(search_count=35)
    await TempoTraceSource(client=client, limit=99).search(checkout_alert(), replay_window())
    assert client.detail_requests == 20


def test_traceql_rejects_quote_in_service_name() -> None:
    with pytest.raises(ValueError, match="unsafe TraceQL value"):
        safe_traceql('checkout" || true')
```

Run: `uv run pytest tests/adapters/test_tempo.py -q`

Expected: PASS.

- [ ] **Step 5: Run quality gates and commit**

Run: `uv run ruff check src/rca_agent/adapters/tempo.py tests/adapters/test_tempo.py && uv run mypy src`

Expected: PASS.

```bash
git add src/rca_agent/adapters/tempo.py tests/adapters/test_tempo.py tests/fixtures/real_replay/tempo_search.json tests/fixtures/real_replay/tempo_trace_error.json
git commit -m "feat: collect Tempo trace evidence"
```

### Task 10: Implement read-only Kubernetes runtime, change, and verification sources

**Files:**
- Create: `src/rca_agent/adapters/kubernetes.py`
- Create: `tests/adapters/test_kubernetes.py`
- Create: `tests/fixtures/real_replay/kubernetes_events.json`
- Create: `tests/fixtures/real_replay/kubernetes_deployment.json`
- Create: `tests/fixtures/real_replay/kubernetes_replicasets.json`
- Create: `deploy/replay/kubernetes-readonly-rbac.yaml`

**Interfaces:**
- Produces: `KubernetesRuntimeSource`, `KubernetesChangeSource`, and `KubernetesVerificationSource`.
- All calls use GET against the Kubernetes API; tests assert no mutating method is available.
- Change evidence uses Deployment revision, image, generation, and managed timestamp.
- Verification evidence compares affected and healthy ReplicaSets/pods and detects recovery after rollout revision change.

- [ ] **Step 1: Add recorded responses and failing read-only mapping tests**

```python
# tests/adapters/test_kubernetes.py
@pytest.mark.asyncio
async def test_kubernetes_change_source_maps_deployment_revision() -> None:
    source = KubernetesChangeSource(client=fixture_kubernetes_client(), default_namespace="payments")

    result = await source.search(checkout_alert(), replay_window())

    change = result.evidence[0]
    assert change.kind == EvidenceKind.CHANGE
    assert change.attributes["change_type"] == "release"
    assert change.attributes["revision"] == "42"
    assert change.attributes["image"] == "registry/checkout:v42"
    assert result.query["method"] == "GET"


def test_kubernetes_sources_expose_no_mutation_method() -> None:
    source = KubernetesRuntimeSource(client=fake_client(), default_namespace="payments")
    assert not hasattr(source, "patch")
    assert not hasattr(source, "delete")
    assert not hasattr(source, "rollout")


def test_replay_role_contains_only_read_verbs() -> None:
    document = list(yaml.safe_load_all(Path("deploy/replay/kubernetes-readonly-rbac.yaml").read_text()))
    role = next(item for item in document if item["kind"] == "Role")
    assert {verb for rule in role["rules"] for verb in rule["verbs"]} == {"get", "list", "watch"}
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `uv run pytest tests/adapters/test_kubernetes.py -q`

Expected: FAIL because Kubernetes sources do not exist.

- [ ] **Step 3: Implement runtime and change GET queries**

```python
# src/rca_agent/adapters/kubernetes.py
def _namespace(alert: Alert, default_namespace: str) -> str:
    return alert.namespace or default_namespace


class KubernetesRuntimeSource:
    name = "kubernetes"

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        namespace = _namespace(alert, self._default_namespace)
        response = await self._client.request_json("GET", f"/api/v1/namespaces/{namespace}/events", params={
            "fieldSelector": f"involvedObject.name={alert.workload or alert.service}",
        })
        records = [event_to_evidence(item) for item in response.payload.get("items", []) if in_window(item, window)]
        return SourceSearchResult(evidence=records, query={
            "source": "kubernetes", "method": "GET", "namespace": namespace,
            "resource": "events", "workload": alert.workload or alert.service,
        })


class KubernetesChangeSource:
    name = "changes"

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        namespace = _namespace(alert, self._default_namespace)
        workload = alert.workload or alert.service
        deployment = await self._client.request_json(
            "GET",
            f"/apis/apps/v1/namespaces/{namespace}/deployments/{workload}",
        )
        labels = deployment.payload["spec"]["selector"]["matchLabels"]
        selector = ",".join(f"{key}={value}" for key, value in sorted(labels.items()))
        replicasets = await self._client.request_json(
            "GET",
            f"/apis/apps/v1/namespaces/{namespace}/replicasets",
            params={"labelSelector": selector},
        )
        evidence = [
            replicaset_change_evidence(namespace, workload, item)
            for item in replicasets.payload.get("items", [])
            if replicaset_changed_in_window(item, window)
        ]
        return SourceSearchResult(evidence=evidence, query={
            "source": "kubernetes", "method": "GET", "namespace": namespace,
            "resources": [f"deployments/{workload}", "replicasets"],
            "label_selector": selector,
        })
```

`replicaset_change_evidence()` sets `change_type="release"`, `revision` from `deployment.kubernetes.io/revision`, `image` from the pod template, and `change_id=f"deployment:{namespace}/{workload}:{revision}"`. Its timestamp is the ReplicaSet creation timestamp, and its reference identifies the ReplicaSet UID.

Map Kubernetes warnings and state changes to `EvidenceKind.VERIFICATION` for runtime context until a dedicated Kubernetes evidence kind is introduced in a later domain plan. Do not overload `LOG`.

Add the exact namespace-scoped permissions used by the replay worker:

```yaml
# deploy/replay/kubernetes-readonly-rbac.yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: rca-replay-reader
  namespace: payments
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: rca-replay-reader
  namespace: payments
rules:
  - apiGroups: [""]
    resources: ["events", "pods"]
    verbs: ["get", "list", "watch"]
  - apiGroups: ["apps"]
    resources: ["deployments", "replicasets"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: rca-replay-reader
  namespace: payments
subjects:
  - kind: ServiceAccount
    name: rca-replay-reader
    namespace: payments
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: rca-replay-reader
```

- [ ] **Step 4: Implement read-only comparison and recovery verification**

```python
class KubernetesVerificationSource:
    name = "verifications"

    async def search(self, alert: Alert, window: QueryWindow) -> SourceSearchResult:
        namespace = _namespace(alert, self._default_namespace)
        response = await self._client.request_json("GET", f"/apis/apps/v1/namespaces/{namespace}/replicasets", params={
            "labelSelector": f"app.kubernetes.io/name={alert.service}",
        })
        records = build_replica_comparison_and_recovery(response.payload, alert, window)
        return SourceSearchResult(evidence=records, query={
            "source": "kubernetes", "method": "GET", "namespace": namespace,
            "resource": "replicasets", "service": alert.service,
        })
```

Emit `compare_instances` support only when a healthy ReplicaSet and the failing revision overlap in the incident window. Emit `rollback_result` with `result="recovered"` only when a later revision reaches its desired ready-replica count after the failing revision; include both revision IDs and readiness timestamps. Otherwise return no recovery evidence. The report may cite a separate Prometheus recovery sample, but this source does not read Prometheus data.

Run: `uv run pytest tests/adapters/test_kubernetes.py -q`

Expected: PASS.

- [ ] **Step 5: Verify only GET is used and commit**

Run: `rg -n 'POST|PUT|PATCH|DELETE' src/rca_agent/adapters/kubernetes.py`

Expected: no matches.

Run: `uv run mypy src && uv run pytest tests/adapters/test_kubernetes.py -q`

Expected: PASS.

```bash
git add src/rca_agent/adapters/kubernetes.py deploy/replay/kubernetes-readonly-rbac.yaml tests/adapters/test_kubernetes.py tests/fixtures/real_replay/kubernetes_events.json tests/fixtures/real_replay/kubernetes_deployment.json tests/fixtures/real_replay/kubernetes_replicasets.json
git commit -m "feat: collect read-only Kubernetes evidence"
```

### Task 11: Load a versioned replay code/config graph

**Files:**
- Create: `src/rca_agent/adapters/yaml_graph.py`
- Create: `tests/adapters/test_yaml_graph.py`
- Create: `tests/fixtures/real_replay/code-graph.yaml`

**Interfaces:**
- Produces: `YamlCodeGraphSource.load(service, version) -> CodeGraphSnapshot`.
- YAML schema contains only `service`, `version`, `nodes`, and `edges`; unknown fields fail validation.
- Graph file SHA-256 is included in the source audit query.

- [ ] **Step 1: Write a failing strict-schema and load test**

```python
# tests/adapters/test_yaml_graph.py
@pytest.mark.asyncio
async def test_yaml_graph_loads_only_matching_service_and_version(tmp_path) -> None:
    path = write_graph(tmp_path, service="checkout-service", version="v42")
    source = YamlCodeGraphSource(path)

    snapshot = await source.load("checkout-service", "v42")

    assert {node.kind for node in snapshot.nodes} >= {"Service", "Method", "API", "Change"}
    assert any(edge.relationship == "AFFECTS" for edge in snapshot.edges)


@pytest.mark.asyncio
async def test_yaml_graph_rejects_wrong_service(tmp_path) -> None:
    source = YamlCodeGraphSource(write_graph(tmp_path, service="other", version="v1"))
    with pytest.raises(ValueError, match="service mismatch"):
        await source.load("checkout-service", "v42")
```

- [ ] **Step 2: Run the test and verify it fails**

Run: `uv run pytest tests/adapters/test_yaml_graph.py -q`

Expected: FAIL because the YAML graph source does not exist.

- [ ] **Step 3: Add YAML dependency and strict graph document model**

```toml
# pyproject.toml dependencies
"pyyaml>=6,<7",
```

```python
# src/rca_agent/adapters/yaml_graph.py
class GraphDocument(StrictModel):
    service: str
    version: str
    nodes: list[GraphNode]
    edges: list[GraphEdge]


class YamlCodeGraphSource:
    name = "yaml-code-graph"

    def __init__(self, path: Path) -> None:
        self._path = path

    async def load(self, service: str, version: str | None = None) -> CodeGraphSnapshot:
        raw = await asyncio.to_thread(self._path.read_text, encoding="utf-8")
        document = GraphDocument.model_validate(yaml.safe_load(raw))
        if document.service != service:
            raise ValueError("code graph service mismatch")
        if version is not None and document.version != version:
            raise ValueError("code graph version mismatch")
        return CodeGraphSnapshot(
            nodes=document.nodes,
            edges=document.edges,
            query={
                "source": self.name,
                "service": service,
                "version": version,
                "sha256": hashlib.sha256(raw.encode("utf-8")).hexdigest(),
            },
        )
```

Use this exact replay graph shape so the release candidate has a bounded path to the failing API:

```yaml
# tests/fixtures/real_replay/code-graph.yaml
service: checkout-service
version: v42
nodes:
  - id: service:checkout-service
    kind: Service
    label: checkout-service
  - id: change:deployment:payments/checkout-api:42
    kind: Change
    label: checkout-api revision 42
  - id: method:checkout.validateConfig
    kind: Method
    label: checkout.validateConfig
  - id: api:/checkout
    kind: API
    label: /checkout
edges:
  - source_id: change:deployment:payments/checkout-api:42
    target_id: method:checkout.validateConfig
    relationship: AFFECTS
  - source_id: method:checkout.validateConfig
    target_id: api:/checkout
    relationship: HANDLES
  - source_id: service:checkout-service
    target_id: api:/checkout
    relationship: EXPOSES
```

- [ ] **Step 4: Add duplicate-node and dangling-edge validation**

```python
@model_validator(mode="after")
def validate_graph(self) -> "GraphDocument":
    node_ids = [node.id for node in self.nodes]
    if len(node_ids) != len(set(node_ids)):
        raise ValueError("duplicate graph node id")
    known = set(node_ids)
    if any(edge.source_id not in known or edge.target_id not in known for edge in self.edges):
        raise ValueError("graph edge references unknown node")
    return self
```

Run: `uv lock && uv run pytest tests/adapters/test_yaml_graph.py -q`

Expected: PASS.

- [ ] **Step 5: Run quality gates and commit**

Run: `uv run ruff check . && uv run mypy src`

Expected: PASS.

```bash
git add pyproject.toml uv.lock src/rca_agent/adapters/yaml_graph.py tests/adapters/test_yaml_graph.py tests/fixtures/real_replay/code-graph.yaml
git commit -m "feat: load versioned replay code graph"
```

### Task 12: Compose real sources and complete the recorded replay

**Files:**
- Create: `src/rca_agent/application/factory.py`
- Create: `src/rca_agent/replay.py`
- Create: `src/rca_agent/production_main.py`
- Create: `tests/e2e/test_real_incident_replay.py`
- Create: `tests/fixtures/real_replay/alert.json`
- Create: `tests/fixtures/real_replay/expected.json`
- Create: `tests/fixtures/real_replay/README.md`
- Modify: `src/rca_agent/application/container.py`
- Modify: `src/rca_agent/worker_main.py`
- Modify: `src/rca_agent/api/app.py`

**Interfaces:**
- Produces: `RealSourceBundleFactory.create(alert) -> EvidenceSourceBundle`.
- Produces: `DefaultInvestigationRunner.run(investigation, payload) -> Investigation`.
- Produces: `python -m rca_agent.replay --alert PATH --wait-seconds 60`.
- Recorded E2E test proves deterministic output without live credentials.

- [ ] **Step 1: Write the failing recorded replay test**

```python
# tests/e2e/test_real_incident_replay.py
@pytest.mark.asyncio
async def test_recorded_real_incident_replays_deterministically(tmp_path) -> None:
    container = recorded_replay_container(tmp_path)
    alert = Alert.model_validate_json(fixture("alert.json").read_text())

    created = await container.investigation_service.create(alert=alert, use_real_sources=True)
    assert created.status == InvestigationStatus.PENDING
    assert await container.worker.run_once("replay-test") is True

    completed = await container.investigation_repository.get(created.id)
    expected = json.loads(fixture("expected.json").read_text())
    assert completed.status == InvestigationStatus.COMPLETED
    assert completed.report.status.value == expected["status"]
    assert completed.candidates[0].category == expected["category"]
    assert completed.candidates[0].id == expected["candidate_id"]
    assert completed.report.confidence >= expected["minimum_confidence"]
    assert {item.kind.value for item in completed.report.key_evidence} >= set(expected["evidence_kinds"])
    assert all(audit.query for audit in completed.source_audits)
```

- [ ] **Step 2: Run the E2E test and verify it fails**

Run: `uv run pytest tests/e2e/test_real_incident_replay.py -q`

Expected: FAIL because the real-source factory and replay container do not exist.

- [ ] **Step 3: Implement source bundle and runner composition**

```python
# src/rca_agent/application/factory.py
class DefaultInvestigationRunner:
    def __init__(self, *, registry: ScenarioRegistry, real_sources: RealSourceBundleFactory | None,
                 clock: Callable[[], datetime]) -> None:
        self._registry = registry
        self._real_sources = real_sources
        self._clock = clock

    async def run(self, investigation: Investigation, payload: JobPayload) -> Investigation:
        if payload.use_real_sources:
            if self._real_sources is None:
                raise RuntimeError("real sources are not configured")
            sources = self._real_sources.create(investigation.alert)
        else:
            scenario = self._registry.get(payload.scenario_id or "wallet-nacos-timeout")
            sources = InMemoryEvidenceSources.from_scenario(scenario)
        orchestrator = IncidentOrchestrator(
            metrics=sources.metrics, logs=sources.logs, traces=sources.traces,
            changes=sources.changes, verifications=sources.verifications,
            code_graph=sources.code_graph,
            additional_sources=sources.additional,
            diagnostic_packs=[ChangeDiagnosticPack()],
            report_builder=ReportBuilder(clock=self._clock), clock=self._clock,
        )
        return await orchestrator.investigate(investigation)


class RealSourceBundleFactory:
    def __init__(self, settings: RuntimeSettings) -> None:
        self._settings = settings

    def create(self, alert: Alert) -> EvidenceSourceBundle:
        del alert
        prometheus_client = JsonHttpClient(self._settings.prometheus)
        elastic_client = JsonHttpClient(self._settings.elastic)
        tempo_client = JsonHttpClient(self._settings.tempo)
        kubernetes_client = JsonHttpClient(self._settings.kubernetes)
        return EvidenceSourceBundle(
            metrics=PrometheusMetricsSource(prometheus_client, DEFAULT_ERROR_RATE_QUERY),
            logs=ElasticLogSource(elastic_client, self._settings.elastic_index),
            traces=TempoTraceSource(tempo_client),
            changes=KubernetesChangeSource(kubernetes_client, self._settings.default_namespace),
            verifications=KubernetesVerificationSource(
                kubernetes_client,
                self._settings.default_namespace,
            ),
            code_graph=YamlCodeGraphSource(self._settings.code_graph_path),
            additional={
                "kubernetes": KubernetesRuntimeSource(
                    kubernetes_client,
                    self._settings.default_namespace,
                )
            },
        )
```

Add production composition in the same file:

```python
def build_production_container(settings: RuntimeSettings) -> ApplicationContainer:
    database = Database.create(settings.database_url)
    repository = SqlInvestigationRepository(database.session_factory)
    jobs = SqlInvestigationJobQueue(database.session_factory)
    registry = ScenarioRegistry.default()
    clock = lambda: datetime.now(UTC)
    runner = DefaultInvestigationRunner(
        registry=registry,
        real_sources=RealSourceBundleFactory(settings),
        clock=clock,
    )
    worker = InvestigationWorker(
        jobs=jobs,
        investigations=repository,
        runner=runner,
        clock=clock,
        lease=timedelta(minutes=5),
    )
    service = InvestigationService(
        registry=registry,
        repository=repository,
        jobs=jobs,
        clock=clock,
    )
    return ApplicationContainer(service, repository, jobs, worker, registry)
```

Update `worker_main.main()` to call `build_production_container(RuntimeSettings.from_env())`. Add `src/rca_agent/production_main.py` containing `app = create_app(build_production_container(RuntimeSettings.from_env()))` so the existing `rca_agent.main:app` remains the no-credential demo entry point.

- [ ] **Step 4: Add replay command and fixture provenance**

```python
# src/rca_agent/replay.py
async def replay(alert_path: Path, wait_seconds: float) -> int:
    settings = RuntimeSettings.from_env()
    container = build_production_container(settings)
    alert = Alert.model_validate_json(alert_path.read_text(encoding="utf-8"))
    investigation = await container.investigation_service.create(alert=alert, use_real_sources=True)
    deadline = asyncio.get_running_loop().time() + wait_seconds
    while asyncio.get_running_loop().time() < deadline:
        loaded = await container.investigation_repository.get(investigation.id)
        if loaded and loaded.status in {InvestigationStatus.COMPLETED, InvestigationStatus.PARTIAL, InvestigationStatus.FAILED}:
            print(loaded.model_dump_json(indent=2))
            return 0 if loaded.status != InvestigationStatus.FAILED else 1
        await asyncio.sleep(1)
    print(f"investigation {investigation.id} did not finish within {wait_seconds}s", file=sys.stderr)
    return 2
```

`tests/fixtures/real_replay/README.md` must record incident source, sanitization date, removed fields, authoritative root cause, allowed use, and SHA-256 hashes of every fixture. The fixture must contain no token, cookie, email address, customer hostname, or public IP.

Use these exact normalized fixture contracts:

```json
// tests/fixtures/real_replay/alert.json
{
  "service": "checkout-service",
  "environment": "production",
  "cluster": "prod-a",
  "namespace": "payments",
  "workload": "checkout-api",
  "alert_time": "2026-07-13T10:00:00+08:00",
  "metric": "http_server_error_rate",
  "current_value": 12.5,
  "threshold": 5,
  "affected_api": "/checkout",
  "instances": ["checkout-api-v42-a", "checkout-api-v42-b"],
  "window_minutes_before": 30,
  "window_minutes_after": 30
}
```

```json
// tests/fixtures/real_replay/expected.json
{
  "status": "confirmed",
  "category": "release",
  "candidate_id": "candidate:release:deployment:payments/checkout-api:42",
  "minimum_confidence": 85,
  "evidence_kinds": ["metric", "log", "trace", "code", "change", "verification"]
}
```

- [ ] **Step 5: Run replay three times, compare stable fields, and commit**

Run: `uv run pytest tests/e2e/test_real_incident_replay.py -q --count=3`

If `pytest-repeat` is not present, run instead:

```bash
for run in 1 2 3; do uv run pytest tests/e2e/test_real_incident_replay.py -q || exit 1; done
```

Expected: all three runs PASS with identical candidate ID, status, category, evidence-kind set, and confidence.

```bash
git add src/rca_agent/application/factory.py src/rca_agent/application/container.py src/rca_agent/api/app.py src/rca_agent/production_main.py src/rca_agent/worker_main.py src/rca_agent/replay.py tests/e2e/test_real_incident_replay.py tests/fixtures/real_replay
git commit -m "feat: replay a recorded production incident"
```

### Task 13: Add opt-in live smoke verification and operator documentation

**Files:**
- Create: `tests/smoke/test_live_sources.py`
- Create: `docker-compose.replay.yml`
- Modify: `README.md`
- Create: `docs/superpowers/audits/2026-07-13-real-incident-replay-acceptance.md`

**Interfaces:**
- Produces: opt-in `RCA_RUN_LIVE_SMOKE=1` source connectivity check.
- Produces: documented database migration, API, worker, replay, audit, failure, and cleanup commands.
- Produces: acceptance evidence mapping every milestone requirement to a command or test.

- [ ] **Step 1: Write skipped-by-default live smoke tests**

```python
# tests/smoke/test_live_sources.py
pytestmark = pytest.mark.skipif(
    os.getenv("RCA_RUN_LIVE_SMOKE") != "1",
    reason="set RCA_RUN_LIVE_SMOKE=1 to query configured read-only sources",
)


@pytest.mark.asyncio
async def test_live_sources_return_sanitized_audits() -> None:
    settings = RuntimeSettings.from_env()
    alert = Alert.model_validate_json(Path(os.environ["RCA_LIVE_ALERT_PATH"]).read_text())
    bundle = RealSourceBundleFactory(settings).create(alert)
    window = QueryWindow(start=alert.alert_time - timedelta(minutes=30), end=alert.alert_time + timedelta(minutes=30))
    for source in (bundle.metrics, bundle.logs, bundle.traces, bundle.changes, bundle.verifications):
        result = await source.search(alert, window)
        serialized = json.dumps(result.query)
        assert "token" not in serialized.lower()
        assert "authorization" not in serialized.lower()
```

- [ ] **Step 2: Add local PostgreSQL compose and document exact operations**

```yaml
# docker-compose.replay.yml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_DB: rca_agent
      POSTGRES_USER: rca_agent
      POSTGRES_PASSWORD: local-only
    ports:
      - "127.0.0.1:55432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U rca_agent -d rca_agent"]
      interval: 2s
      timeout: 2s
      retries: 30
```

README commands must be exact:

```bash
docker compose -f docker-compose.replay.yml up -d
export RCA_DATABASE_URL='postgresql+asyncpg://rca_agent:local-only@127.0.0.1:55432/rca_agent'
uv run alembic upgrade head
uv run uvicorn --app-dir src rca_agent.production_main:app --host 127.0.0.1 --port 8000
uv run python -m rca_agent.worker_main
uv run python -m rca_agent.replay --alert tests/fixtures/real_replay/alert.json --wait-seconds 60
```

- [ ] **Step 3: Run the complete automated acceptance suite**

Run:

```bash
uv sync --dev
uv run alembic upgrade head
uv run ruff check .
uv run ruff format --check .
uv run mypy src
uv run pytest -q
for run in 1 2 3; do uv run pytest tests/e2e/test_real_incident_replay.py -q || exit 1; done
```

Expected: all commands PASS; live smoke tests are reported as skipped unless explicitly enabled.

- [ ] **Step 4: Run opt-in live smoke and verify read-only behavior**

Run only in the approved test environment:

```bash
RCA_RUN_LIVE_SMOKE=1 RCA_LIVE_ALERT_PATH=/absolute/path/to/sanitized-alert.json uv run pytest tests/smoke/test_live_sources.py -q
```

Expected: PASS, with no mutations in Kubernetes audit logs and no source credential appearing in application logs or `source_audits`.

- [ ] **Step 5: Write the acceptance audit and commit**

The audit must contain a table with these rows and authoritative evidence: one-cluster scope, four real sources, PostgreSQL persistence, job recovery, three-run determinism, query audit, partial failure, all-core failure, read-only permissions, restart persistence, fixture sanitization, and SRE review.

```bash
git add README.md docker-compose.replay.yml tests/smoke/test_live_sources.py docs/superpowers/audits/2026-07-13-real-incident-replay-acceptance.md
git commit -m "docs: add real replay acceptance workflow"
```

---

## Plan Coverage Self-Review

| Milestone requirement | Implemented and proven by |
|---|---|
| One real/sanitized Kubernetes incident with an authoritative label | Tasks 10–12 fixture provenance, fixed release ID, graph, and deterministic E2E replay |
| Prometheus, Elastic, Tempo, Kubernetes, and change evidence | Tasks 7–10 connector contracts, recorded responses, and source tests |
| PostgreSQL persistence for the complete investigation | Task 3 migration and round-trip tests |
| Recoverable asynchronous execution without duplicate jobs | Tasks 4–5 lease, reclaim, worker, and polling API tests |
| Generic evidence-based diagnosis rather than wallet/Nacos prose | Task 2 change diagnostic pack and report regression tests |
| Query audit, bounds, redaction, and original references | Tasks 1 and 6–10 source result and adapter tests |
| Versioned code/config relationship used in the evidence gate | Task 11 strict graph schema, hash, and path fixture |
| Partial-source and all-core-source failure behavior | Tasks 1, 12, and the final milestone verification |
| Read-only permissions | Task 10 namespace Role, source-method tests, and live audit-log check |
| Three-run deterministic replay | Task 12 repeated E2E acceptance |
| Operator commands, live smoke test, and acceptance evidence | Task 13 README, compose file, smoke test, and audit document |

No item from section 21 of the approved design is left without a task. The only non-automatable evidence is the approved test-environment access and the final SRE usability review; Task 13 records both as explicit acceptance gates rather than assuming success.

---

## Final Milestone Verification

After Task 13, prove completion requirement by requirement:

1. **Determinism:** run the recorded replay test three times and compare candidate ID, status, key evidence kinds, category, and confidence.
2. **Persistence:** restart API and worker processes, then retrieve the previous investigation and report from PostgreSQL.
3. **Worker recovery:** interrupt a running test job after lease acquisition; verify the same job and investigation IDs are reclaimed after lease expiry with no duplicate evidence IDs.
4. **Auditability:** inspect every `SourceCallAudit` for source, sanitized query, start/completion time, result count, duration, and success.
5. **Partial failure:** force one source timeout; verify remaining evidence persists and the final status is `partial` or lower confidence.
6. **Core failure:** force Prometheus, Elastic, and Tempo failure together; verify status `failed` and no report claims a root cause.
7. **Read-only:** inspect adapter code and the test-cluster Kubernetes audit log; only GET source operations are allowed.
8. **Sanitization:** scan fixtures, evidence JSON, logs, and audit records for the approved secret/PII patterns.
9. **Quality gates:** Ruff, format check, mypy, full pytest, migration upgrade, and replay acceptance all pass.
10. **Human usability:** an SRE traces every key report statement back to an evidence reference and records accept/reject notes in the acceptance audit.

The milestone is incomplete if any item lacks direct evidence, even when the unit suite is green.
