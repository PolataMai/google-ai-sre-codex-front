# Evidence-Driven RCA Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a runnable API that investigates the bundled Nacos configuration incident and returns a confirmed root cause backed by runtime, code, change, contradiction, and rollback evidence.

**Architecture:** Implement a Python modular monolith with immutable domain models, pluggable read-only data-source ports, deterministic analyzers, and an application orchestrator. Keep root-cause scoring and evidence gates as pure functions so the service works without an LLM or external infrastructure.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic 2, uvicorn, pytest, HTTPX, Ruff, mypy, uv

## Global Constraints

- The service must run without cloud credentials, an external database, or an LLM key.
- Investigation adapters are read-only; the API exposes no remediation action.
- A candidate cannot be `confirmed` without runtime, code/graph, change, and successful verification evidence.
- Partial source failure is reported as a data gap; all core runtime sources failing marks an investigation failed.
- The built-in scenario must produce a confirmed Nacos root cause with confidence at least 85.
- Python support floor is 3.11.

---

## Planned File Structure

```text
pyproject.toml                         dependency and quality-tool configuration
src/rca_agent/domain/models.py        alert, evidence, graph, candidate, report models
src/rca_agent/domain/scoring.py       transparent scoring and evidence gates
src/rca_agent/ports/sources.py        read-only source and repository protocols
src/rca_agent/analysis/logs.py        log normalization, clustering, Java stack parser
src/rca_agent/analysis/graph.py       bounded evidence/code graph and correlation
src/rca_agent/analysis/verification.py contradiction and rollback checks
src/rca_agent/adapters/scenarios.py   deterministic bundled incident data
src/rca_agent/adapters/memory.py      in-memory source and investigation repository
src/rca_agent/application/orchestrator.py investigation workflow
src/rca_agent/application/service.py  create/get/report use cases
src/rca_agent/api/app.py              FastAPI factory, routes, error mapping
src/rca_agent/main.py                 uvicorn entry point
tests/...                             focused unit, integration, API, and E2E tests
README.md                             setup, usage, API examples, extension guide
```

### Task 1: Project Foundation and Domain Models

**Files:**
- Create: `pyproject.toml`
- Create: `src/rca_agent/__init__.py`
- Create: `src/rca_agent/domain/__init__.py`
- Create: `src/rca_agent/domain/models.py`
- Test: `tests/domain/test_models.py`

**Interfaces:**
- Produces: `Alert`, `Evidence`, `EvidenceLink`, `TimelineEvent`, `GraphNode`, `GraphEdge`, `SourceError`, `ScoreBreakdown`, `RootCauseCandidate`, `Investigation`, `IncidentReport`, and their enums.

- [ ] **Step 1: Add a model validation test**

```python
def test_alert_requires_timezone_aware_timestamp() -> None:
    with pytest.raises(ValidationError):
        Alert(service="wallet-service", environment="production", cluster="hz-prod-01", alert_time=datetime(2026, 7, 11, 15, 20), metric="error_rate", current_value=35, threshold=5)
```

- [ ] **Step 2: Run the test and verify collection fails**

Run: `uv run pytest tests/domain/test_models.py -v`
Expected: FAIL because `rca_agent.domain.models` does not exist.

- [ ] **Step 3: Add project metadata and domain models**

Use Pydantic models with `extra="forbid"`, timezone validation on `Alert.alert_time`, `default_factory` for all collections, and these exact enum values:

```python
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
```

`Evidence` includes `id`, `kind`, `source`, `occurred_at`, `summary`, `attributes`, `reference`, `query`, and `reliability`. `GraphNode` and `GraphEdge` use stable string IDs and structured attributes. `SourceError` records source, error code, message, and query time. `RootCauseCandidate` includes component scores, evidence IDs, contradiction IDs, total score, status, confidence, and pending validations.

- [ ] **Step 4: Run domain tests**

Run: `uv run pytest tests/domain/test_models.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pyproject.toml src/rca_agent tests/domain/test_models.py
git commit -m "feat: add RCA domain models"
```

### Task 2: Log Clustering and Java Stack Parsing

**Files:**
- Create: `src/rca_agent/analysis/__init__.py`
- Create: `src/rca_agent/analysis/logs.py`
- Test: `tests/analysis/test_logs.py`

**Interfaces:**
- Consumes: `Evidence` and `EvidenceKind`.
- Produces: `normalize_message(message: str) -> str`, `parse_java_stack(text: str, framework_prefixes: tuple[str, ...] = ...) -> ParsedStack`, and `cluster_logs(logs: Sequence[Evidence]) -> list[LogCluster]`.

- [ ] **Step 1: Write normalization, stack, and clustering tests**

```python
def test_parse_java_stack_selects_deepest_cause_and_business_frame() -> None:
    parsed = parse_java_stack(STACK)
    assert parsed.root_exception == "org.yaml.snakeyaml.parser.ParserException"
    assert parsed.business_class == "com.acme.wallet.config.ConfigLoader"
    assert parsed.business_method == "loadChannelConfig"
    assert parsed.line == 126

def test_cluster_logs_groups_dynamic_ids() -> None:
    clusters = cluster_logs([log("traceId=abc123 user=1001"), log("traceId=def456 user=2002")])
    assert len(clusters) == 1
    assert clusters[0].count == 2
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/analysis/test_logs.py -v`
Expected: FAIL because analysis functions do not exist.

- [ ] **Step 3: Implement deterministic parsing and clustering**

Normalize ISO timestamps, UUIDs, IPv4 addresses, `traceId` values, and standalone numbers with compiled regular expressions. Parse `Caused by:` lines and Java frames with:

```python
FRAME_RE = re.compile(r"\s*at\s+(?P<class>[\w.$]+)\.(?P<method>[\w$<>]+)\((?P<file>[^:()]+)(?::(?P<line>\d+))?\)")
```

Select the first frame whose class does not start with `java.`, `jdk.`, `sun.`, `org.springframework.`, `org.apache.`, or `com.sun.`. Cluster by exception class, normalized first line, root exception, and business frame.

- [ ] **Step 4: Run analysis tests**

Run: `uv run pytest tests/analysis/test_logs.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/rca_agent/analysis tests/analysis/test_logs.py
git commit -m "feat: cluster logs and parse Java stacks"
```

### Task 3: Read-Only Ports and Bundled Scenario

**Files:**
- Create: `src/rca_agent/ports/__init__.py`
- Create: `src/rca_agent/ports/sources.py`
- Create: `src/rca_agent/adapters/__init__.py`
- Create: `src/rca_agent/adapters/scenarios.py`
- Create: `src/rca_agent/adapters/memory.py`
- Test: `tests/adapters/test_scenario.py`

**Interfaces:**
- Consumes: domain models.
- Produces: async protocols `MetricsSource.search(alert, window)`, `LogSource.search(...)`, `TraceSource.search(...)`, `ChangeSource.search(...)`, `VerificationSource.search(...)`, `CodeGraphSource.load(service, version)`, plus `ScenarioRegistry`, `InMemoryEvidenceSources`, and `InMemoryInvestigationRepository`.

- [ ] **Step 1: Test scenario completeness and repository isolation**

```python
def test_wallet_scenario_contains_both_evidence_lines() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    assert {e.kind for e in scenario.metrics + scenario.logs + scenario.traces} >= {EvidenceKind.METRIC, EvidenceKind.LOG, EvidenceKind.TRACE}
    assert any(e.attributes.get("change_type") == "config" for e in scenario.changes)
    assert any(e.attributes.get("result") == "recovered" for e in scenario.verifications)
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/adapters/test_scenario.py -v`
Expected: FAIL because scenario adapters do not exist.

- [ ] **Step 3: Define ports and scenario records**

Use `typing.Protocol` for ports. Build one `Scenario` with the exact timeline from the design: config change at 15:19:50+08:00, parser error at 15:20:02, alert at 15:20:30, rollback at 15:30:42, and recovery immediately afterwards. Include a normal instance, three affected instances, a first-error Trace span, Java stack text, a config diff, code graph nodes/edges, and unrelated database/network observations.

- [ ] **Step 4: Implement in-memory adapters**

All `search` methods filter by the requested UTC-aware window and return copies. The repository exposes:

```python
async def save(self, investigation: Investigation) -> None: ...
async def get(self, investigation_id: UUID) -> Investigation | None: ...
```

- [ ] **Step 5: Run adapter tests and commit**

Run: `uv run pytest tests/adapters/test_scenario.py -v`
Expected: PASS.

```bash
git add src/rca_agent/ports src/rca_agent/adapters tests/adapters
git commit -m "feat: add read-only ports and demo incident"
```

### Task 4: Code/Evidence Graph Correlation

**Files:**
- Create: `src/rca_agent/analysis/graph.py`
- Test: `tests/analysis/test_graph.py`

**Interfaces:**
- Consumes: `GraphNode`, `EvidenceLink`, and scenario graph records.
- Produces: `DirectedGraph.add_node`, `DirectedGraph.add_edge`, `DirectedGraph.shortest_path(start, target, max_depth=6)`, and `correlate_evidence(...) -> list[EvidenceLink]`.

- [ ] **Step 1: Write path and correlation tests**

```python
def test_graph_finds_config_change_on_failure_path() -> None:
    path = graph.shortest_path("change:nacos-151950", "api:/wallet/redeem")
    assert path == ["change:nacos-151950", "config:wallet.channel.routing", "method:ConfigLoader.loadChannelConfig", "method:ChannelRouter.selectChannel", "api:/wallet/redeem"]

def test_graph_stops_at_max_depth_and_cycles() -> None:
    assert cyclic.shortest_path("a", "z", max_depth=2) is None
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/analysis/test_graph.py -v`
Expected: FAIL because graph functions do not exist.

- [ ] **Step 3: Implement bounded breadth-first search and evidence links**

Store adjacency lists as `dict[str, list[GraphEdge]]`, track visited node IDs, and return the first path up to six edges. Correlation creates `THROWN_BY`, `READS_CONFIG`, `CHANGED`, `AFFECTS`, `PRECEDES`, and `VALIDATES` links only when the referenced graph path or shared structured attributes exist.

- [ ] **Step 4: Run graph tests and commit**

Run: `uv run pytest tests/analysis/test_graph.py -v`
Expected: PASS.

```bash
git add src/rca_agent/analysis/graph.py tests/analysis/test_graph.py
git commit -m "feat: correlate evidence through code graph"
```

### Task 5: Verification, Scoring, and Evidence Gates

**Files:**
- Create: `src/rca_agent/analysis/verification.py`
- Create: `src/rca_agent/domain/scoring.py`
- Test: `tests/domain/test_scoring.py`
- Test: `tests/analysis/test_verification.py`

**Interfaces:**
- Consumes: candidates, evidence, evidence links, alert, and timeline.
- Produces: `verify_candidate(candidate, context) -> VerificationResult` and `score_candidate(candidate, evidence_by_id) -> RootCauseCandidate`.

- [ ] **Step 1: Write evidence-gate boundary tests**

```python
def test_high_numeric_score_cannot_confirm_without_verification() -> None:
    candidate = complete_candidate(verification_ids=[])
    result = score_candidate(candidate, evidence_by_id)
    assert result.status == CandidateStatus.HIGH_PROBABILITY

def test_confirmed_requires_runtime_code_change_and_recovery() -> None:
    result = score_candidate(complete_candidate(), evidence_by_id)
    assert result.status == CandidateStatus.CONFIRMED
    assert result.confidence >= 85

def test_strong_time_contradiction_rules_candidate_out() -> None:
    result = score_candidate(candidate_with_change_after_failure(), evidence_by_id)
    assert result.status == CandidateStatus.RULED_OUT
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/domain/test_scoring.py tests/analysis/test_verification.py -v`
Expected: FAIL because scoring and verification functions do not exist.

- [ ] **Step 3: Implement verification rules**

Check change-before-first-error ordering, affected versus normal instances, first-error Span alignment, change-on-code-path, unrelated path behavior, and post-rollback recovery. Each rule emits a `verification` evidence record with `outcome` equal to `supports`, `contradicts`, or `unknown`.

- [ ] **Step 4: Implement transparent scoring**

Compute components with maximums `{temporal: 20, trace: 20, code: 20, change: 15, scope: 10, validation: 15}`, subtract 15 per strong contradiction, clamp to 0–100, then apply the design's status gates. Missing source data can lower status but cannot be replaced by assumptions.

- [ ] **Step 5: Run tests and commit**

Run: `uv run pytest tests/domain/test_scoring.py tests/analysis/test_verification.py -v`
Expected: PASS.

```bash
git add src/rca_agent/domain/scoring.py src/rca_agent/analysis/verification.py tests/domain/test_scoring.py tests/analysis/test_verification.py
git commit -m "feat: verify and score root cause candidates"
```

### Task 6: Orchestration and Report Building

**Files:**
- Create: `src/rca_agent/application/__init__.py`
- Create: `src/rca_agent/application/orchestrator.py`
- Create: `src/rca_agent/application/service.py`
- Test: `tests/application/test_orchestrator.py`

**Interfaces:**
- Consumes: all source ports, repository, analyzers, and domain rules.
- Produces: `IncidentOrchestrator.investigate(alert) -> Investigation`, `InvestigationService.create(...)`, `.get(...)`, and `.report(...)`.

- [ ] **Step 1: Write completed, partial-failure, and all-runtime-failure tests**

```python
async def test_orchestrator_confirms_demo_root_cause(orchestrator) -> None:
    investigation = await orchestrator.investigate(demo_alert)
    assert investigation.status == InvestigationStatus.COMPLETED
    assert investigation.candidates[0].status == CandidateStatus.CONFIRMED
    assert "wallet.channel.routing" in investigation.report.root_cause

async def test_partial_source_failure_is_audited(partial_orchestrator) -> None:
    investigation = await partial_orchestrator.investigate(demo_alert)
    assert investigation.status == InvestigationStatus.COMPLETED
    assert investigation.source_errors[0].source == "metrics"

async def test_all_runtime_sources_failing_fails_investigation(failing_orchestrator) -> None:
    investigation = await failing_orchestrator.investigate(demo_alert)
    assert investigation.status == InvestigationStatus.FAILED
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/application/test_orchestrator.py -v`
Expected: FAIL because orchestration does not exist.

- [ ] **Step 3: Implement source collection and failure isolation**

Call runtime ports concurrently with `asyncio.gather(..., return_exceptions=True)`, record `SourceError` for failures, and continue. Fail only when metrics, logs, and traces all fail; zero search results are valid successful queries.

- [ ] **Step 4: Implement deterministic candidate generation and reporting**

Generate configuration candidates only from correlated stack/config/change paths. Generate noise candidates only when corresponding observations exist. Sort candidates by status priority and score. Build a report containing root cause, code location, causal chain, key evidence, impact, recommendations, candidate summary, confidence, data gaps, and audit metadata.

- [ ] **Step 5: Run tests and commit**

Run: `uv run pytest tests/application/test_orchestrator.py -v`
Expected: PASS.

```bash
git add src/rca_agent/application tests/application/test_orchestrator.py
git commit -m "feat: orchestrate evidence-driven investigations"
```

### Task 7: FastAPI Surface and Stable Errors

**Files:**
- Create: `src/rca_agent/api/__init__.py`
- Create: `src/rca_agent/api/app.py`
- Create: `src/rca_agent/main.py`
- Test: `tests/api/test_api.py`

**Interfaces:**
- Consumes: `InvestigationService` and `ScenarioRegistry`.
- Produces: `create_app() -> FastAPI` with the five designed endpoints.

- [ ] **Step 1: Write API contract tests**

```python
def test_scenario_investigation_returns_confirmed_report(client) -> None:
    created = client.post("/api/v1/investigations", json={"scenario_id": "wallet-nacos-timeout"})
    assert created.status_code == 201
    investigation_id = created.json()["id"]
    report = client.get(f"/api/v1/investigations/{investigation_id}/report")
    assert report.status_code == 200
    assert report.json()["status"] == "confirmed"

def test_unknown_investigation_has_stable_error(client) -> None:
    response = client.get("/api/v1/investigations/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "investigation_not_found"
```

- [ ] **Step 2: Verify tests fail**

Run: `uv run pytest tests/api/test_api.py -v`
Expected: FAIL because the API does not exist.

- [ ] **Step 3: Implement app factory and routes**

Create dependencies once in `create_app`, attach them to `app.state`, map `KeyError`/domain not-found errors to stable JSON, and expose:

```text
GET  /health
GET  /api/v1/scenarios
POST /api/v1/investigations
GET  /api/v1/investigations/{id}
GET  /api/v1/investigations/{id}/report
```

Return 201 from creation, 404 for unknown IDs/scenarios, and FastAPI's 422 response for invalid bodies.

- [ ] **Step 4: Run API tests and commit**

Run: `uv run pytest tests/api/test_api.py -v`
Expected: PASS.

```bash
git add src/rca_agent/api src/rca_agent/main.py tests/api/test_api.py
git commit -m "feat: expose RCA investigation API"
```

### Task 8: End-to-End Acceptance, Documentation, and Quality Gates

**Files:**
- Create: `tests/e2e/test_wallet_nacos_incident.py`
- Create: `README.md`
- Create: `.gitignore`
- Modify: `pyproject.toml`

**Interfaces:**
- Consumes: public API only.
- Produces: verified setup instructions, extension guidance, and final acceptance evidence.

- [ ] **Step 1: Add an end-to-end evidence-chain test**

```python
def test_wallet_incident_has_closed_evidence_chain(client) -> None:
    created = client.post("/api/v1/investigations", json={"scenario_id": "wallet-nacos-timeout"}).json()
    report = client.get(f"/api/v1/investigations/{created['id']}/report").json()
    assert report["status"] == "confirmed"
    assert report["confidence"] >= 85
    assert report["code_location"] == "ConfigLoader.loadChannelConfig(ConfigLoader.java:126)"
    assert report["configuration_key"] == "wallet.channel.routing"
    assert {item["kind"] for item in report["key_evidence"]} >= {"metric", "log", "trace", "code", "change", "verification"}
    assert report["causal_chain"][0] == "Nacos configuration changed"
    assert report["causal_chain"][-1] == "wallet redeem requests returned HTTP 500"
```

- [ ] **Step 2: Verify the acceptance test detects missing report fields**

Run: `uv run pytest tests/e2e/test_wallet_nacos_incident.py -v`
Expected: FAIL until all acceptance fields are present.

- [ ] **Step 3: Complete README and quality configuration**

Document `uv sync --dev`, `uv run uvicorn rca_agent.main:app --reload`, the scenario curl commands, report semantics, scoring table, read-only safety boundary, project layout, and how to implement each source protocol. Configure Ruff for Python 3.11 with line length 100 and mypy with Pydantic plugin support.

- [ ] **Step 4: Run the full verification suite**

Run:

```bash
uv sync --dev
uv run ruff check .
uv run ruff format --check .
uv run mypy src
uv run pytest -q
```

Expected: all commands exit 0 and all tests pass.

- [ ] **Step 5: Start the real server and smoke-test it**

Run the server, call `/health`, create the scenario investigation, fetch its report, and verify the returned JSON has `status=confirmed` and `confidence>=85`.

- [ ] **Step 6: Commit**

```bash
git add README.md .gitignore pyproject.toml tests/e2e
git commit -m "docs: add RCA demo and acceptance workflow"
```

### Task 9: Completion Audit Against the Design

**Files:**
- Modify only files found deficient by the audit.

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-07-11-evidence-driven-rca-agent-design.md` and all runtime/test evidence.
- Produces: requirement-by-requirement completion evidence.

- [ ] **Step 1: Map every design section to implementation evidence**

Inspect sections 1–15 and record the file, test, or live API response that proves each included requirement. Treat missing or indirect evidence as incomplete.

- [ ] **Step 2: Repair every uncovered requirement with a failing test first**

For each gap, add a focused regression test, run it to observe failure, implement the smallest design-aligned correction, and rerun the focused test.

- [ ] **Step 3: Re-run all quality and runtime checks**

Run the exact commands from Task 8 and repeat the live API smoke test. Expected: every check exits 0 and the report satisfies all acceptance assertions.

- [ ] **Step 4: Commit audit repairs if any**

```bash
git add -A
git commit -m "test: close RCA MVP acceptance gaps"
```
