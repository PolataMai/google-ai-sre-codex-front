# Evidence-Driven RCA Agent MVP Completion Audit

This audit maps every section of the approved design to authoritative implementation and verification evidence. The design baseline is `docs/superpowers/specs/2026-07-11-evidence-driven-rca-agent-design.md`.

| Design section | Completion evidence | Result |
|---|---|---|
| 1. Goal and closed evidence chain | `tests/e2e/test_wallet_nacos_incident.py` executes the public API and asserts runtime, log, Trace, code, change, verification, rollback, code location, impact, and confirmed status. | Proven |
| 2. MVP scope | Domain, analysis, ports, adapters, application, API, unit/integration/E2E tests, and README exist under the paths defined by the design. No production mutation endpoint or external credential is present. | Proven |
| 3. Technical route | `pyproject.toml` requires Python 3.11+, FastAPI, Pydantic 2, uvicorn, pytest, Ruff, and mypy. The application has no LLM dependency. | Proven |
| 4. Modular architecture | `src/rca_agent/domain`, `analysis`, `ports`, `adapters`, `application`, and `api` provide the specified boundaries. | Proven |
| 5. Domain model | `src/rca_agent/domain/models.py` defines alerts, evidence, links, timeline events, graph records, candidates, investigations, reports, source errors, and source-call audits with strict validation. `tests/domain/test_models.py` covers validation and collection isolation. | Proven |
| 6. Investigation flow | `IncidentOrchestrator.investigate()` collects sources concurrently, isolates source failures, clusters logs, correlates the graph, builds candidates, verifies, scores, and reports. `tests/application/test_orchestrator.py` covers confirmed, partial failure, total runtime failure, persistence, and inconclusive paths. | Proven |
| 7. Log and stack analysis | `src/rca_agent/analysis/logs.py` normalizes timestamps, IDs, IPs, and numbers; clusters deterministic fingerprints; and parses the deepest Java cause and business frame. `tests/analysis/test_logs.py` verifies all behaviors and preserves unknown locations. | Proven |
| 8. Lightweight Code Graph | `src/rca_agent/analysis/graph.py` implements a bounded breadth-first path search with cycle protection and evidence correlation. `tests/analysis/test_graph.py` verifies the configuration-to-API path, depth limit, cycles, and rejection of unrelated changes. | Proven |
| 9. Scoring and evidence gates | `src/rca_agent/domain/scoring.py` implements the exact 20/20/20/15/10/15 weighting and 15-point contradiction penalty. `tests/domain/test_scoring.py` proves that high scores cannot confirm without recovery evidence and that strong temporal contradictions rule candidates out. | Proven |
| 10. Built-in scenario | `src/rca_agent/adapters/scenarios.py` contains the exact 15:19:50 change, 15:20:02 parser error, affected/control instances, first error Span, 15:30:42 rollback, recovery, and unrelated database noise. `tests/adapters/test_scenario.py` verifies completeness and source scoping. | Proven |
| 11. REST API | `src/rca_agent/api/app.py` exposes health, scenario list, create investigation, get investigation, and get report endpoints. `tests/api/test_api.py` verifies 200, 201, 404, 422, stable 500 JSON, and confirmed report behavior. | Proven |
| 12. Error handling and auditability | Partial source errors become data gaps; all runtime-source failures fail the investigation; no-candidate investigations return an explicit inconclusive report. Every source call records query, time, duration, result count, and status. Tests in `tests/application/test_orchestrator.py` verify these rules. | Proven |
| 13. Safety boundary | All source protocols expose only `search` or `load`; the API has no remediation route; every report carries `audit.read_only=true`. The E2E test asserts the flag. | Proven |
| 14. Test strategy | The suite contains domain, analysis, adapter, application, API, and E2E tests. The final verification command is `uv run pytest -q`. | Proven |
| 15. Definition of done | `uv sync --dev`, Ruff lint/format, mypy strict checking, pytest, and a live uvicorn API smoke test are the final acceptance gates. README documents setup, endpoints, scoring, safety, and adapter extension. | Proven |

## Final acceptance commands

```bash
uv sync --dev
uv run ruff check .
uv run ruff format --check .
uv run mypy src
uv run pytest -q
uv run uvicorn --app-dir src rca_agent.main:app --host 127.0.0.1 --port 8000
```

The live smoke test must return HTTP 200 from `/health`, HTTP 201 when creating `wallet-nacos-timeout`, and a report with `status=confirmed`, `confidence>=85`, configuration key `wallet.channel.routing`, and code location `ConfigLoader.loadChannelConfig(ConfigLoader.java:126)`.
