# 证据驱动的故障根因定位 Agent

这是一个可独立运行的 AI SRE MVP。它不会根据告警“猜”根因，而是把指标、日志、Trace、代码关系、配置变更和验证结果组成证据链，再用透明规则判断候选根因。

项目内置一个完整事故：`wallet.channel.routing` 的 Nacos YAML 配置被误改，导致 `ConfigLoader.java:126` 抛出 `ParserException`，钱包赎回接口批量返回 HTTP 500；配置回滚后恢复。

## 已实现能力

- 告警标准化与调查任务管理。
- 指标、日志、Trace、变更、验证和 Code Graph 的只读适配器接口。
- 动态字段归一、错误日志聚类和 Java 堆栈解析。
- 运行态证据与变更证据的并行收集。
- 最大深度为 6 的代码图路径搜索和证据关联。
- 时间顺序、异常/对照实例、回滚恢复和强反证检查。
- 0–100 分的透明评分与 `confirmed` 证据门禁。
- 结构化调查结果、根因报告、时间线、数据缺口和审计信息。
- 每次数据源调用的查询范围、开始/完成时间、结果数量和成功状态。
- FastAPI REST API、OpenAPI 文档和内置事故场景。

服务不需要云凭据、外部数据库或 LLM Key。大模型可以在未来作为调查规划或文本归纳的可选适配器，但不能绕过证据门禁。

## 快速启动

要求 Python 3.11 或更高版本，并安装 [uv](https://docs.astral.sh/uv/)。

```bash
uv sync --dev
uv run uvicorn --app-dir src rca_agent.main:app --host 127.0.0.1 --port 8000
```

浏览器打开：

- API 文档：<http://127.0.0.1:8000/docs>
- 健康检查：<http://127.0.0.1:8000/health>

## 运行内置事故

列出场景：

```bash
curl -s http://127.0.0.1:8000/api/v1/scenarios
```

创建调查：

```bash
curl -s -X POST http://127.0.0.1:8000/api/v1/investigations \
  -H 'Content-Type: application/json' \
  -d '{"scenario_id":"wallet-nacos-timeout"}'
```

复制响应中的 `id`，读取根因报告：

```bash
curl -s http://127.0.0.1:8000/api/v1/investigations/INVESTIGATION_ID/report
```

关键结果如下：

```json
{
  "status": "confirmed",
  "configuration_key": "wallet.channel.routing",
  "code_location": "ConfigLoader.loadChannelConfig(ConfigLoader.java:126)",
  "confidence": 100,
  "impact": {
    "failed_requests": 24312,
    "duration_minutes": 11
  }
}
```

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 健康检查 |
| GET | `/api/v1/scenarios` | 列出内置事故 |
| POST | `/api/v1/investigations` | 用场景或告警创建调查 |
| GET | `/api/v1/investigations/{id}` | 获取完整调查与证据图 |
| GET | `/api/v1/investigations/{id}/report` | 获取根因报告 |

`POST /api/v1/investigations` 必须且只能提供 `scenario_id` 或 `alert` 之一。直接提供告警的格式：

```json
{
  "alert": {
    "service": "wallet-service",
    "environment": "production",
    "cluster": "hz-prod-01",
    "alert_time": "2026-07-11T15:20:30+08:00",
    "metric": "http_server_error_rate",
    "current_value": 35,
    "threshold": 5,
    "affected_api": "/wallet/redeem",
    "instances": ["wallet-v2-1"]
  }
}
```

当前内存适配器仅含内置事故的数据。自定义告警可用于检验窗口过滤和“证据不足时不确认”的行为；接入真实平台后将查询实际数据源。

## 证据评分

| 维度 | 最高分 |
|---|---:|
| 时间相关性 | 20 |
| Trace/调用链相关性 | 20 |
| 代码/配置相关性 | 20 |
| 变更相关性 | 15 |
| 影响范围匹配 | 10 |
| 验证或回滚结果 | 15 |

每条强反证扣 15 分。候选只有同时满足以下条件才能成为 `confirmed`：

- 总分至少 85。
- 同时存在运行态、代码图谱和变更证据。
- 存在成功的回滚或恢复验证。
- 不存在未解释的强反证。

否则只能成为 `high_probability`、`needs_verification` 或 `ruled_out`。置信度是规则得分，不是大模型主观概率。

当没有任何候选满足证据路径要求时，系统仍会返回报告，但状态为
`needs_verification`、置信度为 0，并明确写出“当前证据不足，无法确认唯一根因”，
不会用通用故障原因填充结论。

## 工程结构

```text
src/rca_agent/
├── domain/       领域模型、评分和证据门禁
├── analysis/     日志、堆栈、图关联和反证验证
├── ports/        只读数据源与仓储协议
├── adapters/     内存数据源和内置事故场景
├── application/  调查编排、报告和应用服务
└── api/          FastAPI 路由与错误模型
```

## 接入真实数据源

在 `src/rca_agent/ports/sources.py` 中实现对应协议：

- `MetricsSource.search()`：Prometheus、VictoriaMetrics 等。
- `LogSource.search()`：Loki、Elasticsearch、SLS 等。
- `TraceSource.search()`：OpenTelemetry、SkyWalking、Jaeger 等。
- `ChangeSource.search()`：Git、CI/CD、Nacos、Apollo、数据库变更平台等。
- `VerificationSource.search()`：实例对比、回滚结果和只读检查。
- `CodeGraphSource.load()`：AST 索引或图数据库快照。

每条 `Evidence` 必须保留数据源、查询参数、发生时间和原始证据引用。生产适配器应在自身边界实现超时、分页、速率限制和脱敏，返回结构化证据，不返回未经约束的大段文本。

## 安全边界

- 所有调查端口均为只读。
- API 没有回滚、扩容、流量切换或实例隔离操作。
- 报告中的处置内容只是建议。
- 未来的写操作必须使用独立端口，并经过预览、影响评估、人工批准和审计。

## 验证

```bash
uv run ruff check .
uv run ruff format --check .
uv run mypy src
uv run pytest -q
```

设计和实施基线位于：

- `docs/superpowers/specs/2026-07-11-evidence-driven-rca-agent-design.md`
- `docs/superpowers/plans/2026-07-11-evidence-driven-rca-agent.md`
