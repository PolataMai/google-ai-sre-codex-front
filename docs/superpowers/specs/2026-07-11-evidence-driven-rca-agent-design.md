# 证据驱动故障根因定位 Agent：MVP 设计

## 1. 目标

构建一套可以独立运行和演示的故障根因定位服务。服务接收标准化告警，沿运行态证据线和变更证据线收集信息，将日志、Trace、指标、代码关系与变更记录汇入证据图，最后输出可审计的根因报告。

首版的核心验收标准是：在不配置大模型和外部监控平台的情况下，内置的 Nacos 配置故障案例可以稳定复现以下闭环：

```text
告警 → 运行态异常 → 异常堆栈 → 代码方法 → 配置 Key
    → 最近配置变更 → 反证检查 → 回滚验证 → 已确认根因
```

系统不得用缺少证据的推测填充根因。证据不足时，候选只能标记为“待验证”或“高概率”，不能标记为“已确认”。

## 2. 首版范围

### 包含

- 告警标准化和调查任务管理。
- Metrics、Logs、Traces、Changes、Code Graph 的统一适配器接口。
- 可重复执行的内存数据源和 Nacos 配置错误示例事故。
- 日志模板聚类、Java 异常堆栈解析和根异常提取。
- 运行态时间线和变更时间线构建。
- 服务、API、方法、配置与变更之间的轻量代码图谱。
- 证据图、根因候选、反证、评分和置信等级。
- 结构化 JSON 报告和可读文本摘要。
- 创建调查、查询调查、读取报告和列出示例事故的 REST API。
- 单元测试、集成测试、API 测试和使用说明。

### 不包含

- 真实生产平台凭据及厂商专属实现。
- 自动执行生产回滚、扩容或流量切换。
- 向量数据库、图数据库或消息队列部署。
- 依赖 LLM 才能完成的推理步骤。
- 多租户、SSO、RBAC 和持久化数据库。

这些能力通过端口和模型边界预留，但不阻塞首版闭环。

## 3. 技术路线

采用 Python 3.11+、FastAPI、Pydantic 和 pytest，构建模块化单体。

选择模块化单体的原因：首版需要验证证据关联和根因判定逻辑，而不是验证分布式部署。各分析模块通过明确接口隔离，未来可以按吞吐和团队边界拆分为独立服务。

不直接采用多 Agent 对话作为控制平面。首版 Orchestrator 使用确定性工作流并行调用分析器，确保测试可重复、错误可定位。LLM 以后可作为 `NarrativeGenerator` 或 `InvestigationPlanner` 的可选实现，但不得绕过证据门禁。

## 4. 总体架构

```text
REST API
   │
   ▼
Incident Application Service
   │
   ▼
Incident Orchestrator
   ├── Observability Analyzer
   │    ├── Metrics Port
   │    ├── Logs Port
   │    └── Traces Port
   ├── Change Analyzer
   │    └── Changes Port
   ├── Code Correlator
   │    └── Code Graph Port
   ├── Verification Engine
   ├── Candidate Scorer
   └── Report Builder
            │
            ▼
   Investigation Repository
```

模块边界：

- `domain`：事件、证据、时间线、候选、调查和报告模型，以及纯领域规则。
- `application`：调查用例、编排流程和事务边界。
- `ports`：外部数据源与存储接口。
- `adapters`：内存数据源、示例数据和未来厂商接入点。
- `analysis`：日志聚类、堆栈解析、关联、反证和评分算法。
- `api`：FastAPI 路由、请求响应模型和错误映射。

## 5. 领域模型

### IncidentAlert

包含服务、环境、集群、告警时间、指标、当前值、阈值、受影响 API、实例、Trace ID、调查窗口等标准字段。

### Evidence

所有证据使用统一信封：

- `id`：稳定标识。
- `kind`：metric、log、trace、stack、code、change、verification。
- `source`：数据源名称。
- `occurred_at`：证据发生时间。
- `summary`：人类可读摘要。
- `attributes`：结构化内容。
- `reference`：原始证据地址或本地标识。
- `query`：生成该证据的查询参数。
- `reliability`：来源可靠度，范围 0 到 1。

### EvidenceLink

表达证据间的有向关系，例如 `PRECEDES`、`OBSERVED_ON`、`THROWN_BY`、`READS_CONFIG`、`CHANGED`、`AFFECTS`、`VALIDATES` 和 `CONTRADICTS`。

### RootCauseCandidate

包含候选描述、类别、支持证据、反证、分项得分、总分、置信度、状态和待执行验证。

状态固定为：

- `confirmed`
- `high_probability`
- `needs_verification`
- `ruled_out`

### Investigation

保存告警、执行状态、时间线、证据、证据关系、候选、最终报告以及数据源错误。状态为 `pending`、`running`、`completed` 或 `failed`。

## 6. 调查数据流

1. API 校验告警并创建调查，立即返回调查 ID。
2. Orchestrator 根据告警时间计算查询窗口。
3. Observability Analyzer 查询指标、日志和 Trace；单个来源失败不会丢弃其他来源结果。
4. Log Analyzer 对日志做模板归一和指纹聚类，解析代表性堆栈的异常类、根异常、业务帧、类、方法和行号。
5. Trace Analyzer 找出第一个错误 Span，并比较正常与异常路径。
6. Change Analyzer 查询窗口内的代码、配置、发布、数据库和基础设施变更。
7. Code Correlator 根据异常方法、Trace Span、API、配置 Key 和变更对象建立证据关系。
8. Candidate Generator 只从已建立的关系路径产生候选，不从通用故障列表生成候选。
9. Verification Engine 检查时间顺序、影响范围、正常/异常实例差异、无关路径、同集群差异和回滚结果，并记录支持或反证。
10. Scorer 计算候选得分并应用证据门禁。
11. Report Builder 输出根因、故障链路、关键证据、影响范围、候选表、处置建议、置信度和数据缺口。

## 7. 日志与堆栈分析

日志聚类采用确定性指纹：

- 将 UUID、Trace ID、数字、IP 和时间戳归一为占位符。
- 组合日志级别、异常类、归一化消息和业务堆栈帧形成指纹。
- 每簇保存计数、首次/末次发生时间、实例、版本、Trace ID 和代表样本。

Java 堆栈解析器提取：

- 顶层异常类与消息。
- 最深层 `Caused by` 异常。
- 第一个非 JDK、非框架业务帧。
- 类名、方法、文件和代码行。

解析失败时保留原日志证据并记录缺口，不能伪造代码位置。

## 8. 轻量 Code Graph

首版用内存邻接表表达节点和边，不引入图数据库。

节点类型至少包括 Service、API、Method、ConfigKey、Commit、Release、Change 和 LogCluster。边至少包括：

- `API --HANDLED_BY--> Method`
- `Method --CALLS--> Method`
- `Method --READS_CONFIG--> ConfigKey`
- `Change --CHANGED--> ConfigKey|Method`
- `Release --CONTAINS--> Commit`
- `LogCluster --THROWN_BY--> Method`

图查询负责回答：异常方法与变更对象之间是否存在受约束的短路径。首版最大搜索深度为 6，并防止环路。

## 9. 评分和证据门禁

总分采用 0–100 的透明加权模型：

| 维度 | 权重 |
|---|---:|
| 时间相关性 | 20 |
| Trace/调用链相关性 | 20 |
| 代码/配置相关性 | 20 |
| 变更相关性 | 15 |
| 影响范围匹配 | 10 |
| 验证或回滚结果 | 15 |

每条有效反证扣 15 分，总分截断到 0–100。

状态规则：

- `confirmed`：得分至少 85；至少包含运行态、代码/图谱、变更三类证据；存在成功验证或回滚证据；不存在未解释的强反证。
- `high_probability`：得分至少 70，且至少包含运行态和变更或代码证据，但尚无闭环验证。
- `needs_verification`：存在关联证据但不满足更高等级门禁。
- `ruled_out`：得分低于 30，或关键时间顺序矛盾，或存在明确反证。

置信度等于经过门禁校正后的分数，不使用模型主观概率。

## 10. 内置演示案例

案例模拟 `wallet-service` 在 2026-07-11 15:20 左右发生批量 500：

- 15:19:50，Nacos 配置 `wallet.channel.routing` 删除 `timeout` 的值。
- 15:20:02，所有加载新配置的实例出现 SnakeYAML `ParserException`。
- 堆栈指向 `ConfigLoader.loadChannelConfig(ConfigLoader.java:126)`。
- Code Graph 表明该方法读取上述配置，并位于 `/wallet/redeem` 的执行路径上。
- Trace 显示 `channel-router.selectChannel` 是第一个错误 Span。
- 未刷新配置的对照实例正常。
- 15:30:42 配置回滚，随后错误率恢复。

预期结果为一个 `confirmed` 候选，置信度不低于 85，并给出完整证据链。另加入“网络抖动”或“数据库连接异常”噪声候选证据，验证系统不会将无关联现象误判为根因。

## 11. API

- `GET /health`：健康检查。
- `GET /api/v1/scenarios`：列出内置案例。
- `POST /api/v1/investigations`：用告警或场景 ID 创建并执行调查。
- `GET /api/v1/investigations/{id}`：获取完整调查状态和证据。
- `GET /api/v1/investigations/{id}/report`：获取结构化根因报告。

首版调查在请求内同步执行，接口模型保留状态字段。后续切换任务队列时无需改变查询 API。

## 12. 错误处理和可审计性

- 输入无效返回 422，场景或调查不存在返回 404。
- 数据源超时或失败写入 `source_errors`，其他分析继续执行。
- 所有适配器调用记录来源、查询参数、时间和结果状态。
- 若所有核心运行态数据源均失败，调查标记 `failed`。
- 若部分来源失败但仍可形成结果，调查标记 `completed`，报告列出数据缺口并降低候选等级。
- 未知内部错误返回稳定错误码，不在 API 响应中泄漏堆栈。

## 13. 安全边界

- 首版所有工具均为只读。
- 不提供回滚执行 API，只输出建议和验证结果。
- 原始证据引用与查询参数进入审计记录。
- 适配器接口区分查询能力和未来动作能力，避免误将生产写操作接入调查流程。

## 14. 测试策略

- 领域单元测试：评分边界、证据门禁、反证扣分和状态转换。
- 分析单元测试：日志归一、聚类、堆栈解析、图路径搜索和时间相关性。
- 编排测试：数据源部分失败、无证据、存在强反证和确认根因流程。
- API 测试：健康检查、参数校验、场景执行、404 和报告格式。
- 端到端测试：运行 Nacos 案例，断言根因类别、代码位置、配置 Key、证据链、确认状态和置信度。

## 15. 完成定义

- 新环境按照 README 可以安装并启动服务。
- API 可以执行内置案例并返回完整报告。
- 报告中的已确认根因满足证据门禁。
- 数据源失败时行为符合错误处理设计。
- 全部自动化测试通过。
- 代码格式、静态检查和类型检查通过。
- 项目不需要任何云凭据或 LLM Key 即可演示。
