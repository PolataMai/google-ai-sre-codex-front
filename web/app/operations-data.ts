export type StatusTone = "healthy" | "warning" | "critical" | "info" | "neutral";

export interface OverviewMetric {
  label: string;
  value: string;
  detail: string;
  tone: StatusTone;
}

export interface RiskTrendPoint {
  date: string;
  label: string;
  high: number;
  medium: number;
  low: number;
}

export interface RecentChange {
  id: string;
  title: string;
  service: string;
  source: "发布" | "配置" | "数据库";
  risk: "高风险" | "中风险" | "低风险";
  status: string;
  tone: StatusTone;
  changedAt: string;
}

export interface AttentionItem {
  title: string;
  detail: string;
  meta: string;
  tone: StatusTone;
}

export interface IncidentRecord {
  id: string;
  title: string;
  priority: "P1" | "P2" | "P3";
  status: string;
  tone: StatusTone;
  service: string;
  owner: string;
  startedAt: string;
  impact: string;
  linkedChanges: readonly string[];
}

export interface ServiceRecord {
  name: string;
  description: string;
  owner: string;
  environment: string;
  health: string;
  tone: StatusTone;
  availability: string;
  activeIncidents: number;
  recentChanges: number;
}

export interface SourceConnection {
  name: string;
  category: "发布变更" | "配置变更" | "数据库变更";
  provider: string;
  status: string;
  tone: StatusTone;
  lastSync: string;
  latency: string;
  records24h: number;
  coverage: string;
}

export const OVERVIEW_METRICS: readonly OverviewMetric[] = [
  { label: "生产服务", value: "28", detail: "26 个健康 · 1 个降级 · 1 个观察", tone: "healthy" },
  { label: "近 7 天变更", value: "142", detail: "较上周减少 8.4%", tone: "info" },
  { label: "进行中事故", value: "2", detail: "P1 0 个 · P2 1 个", tone: "warning" },
  { label: "高风险变更", value: "6", detail: "4 个已完成 · 2 个待关注", tone: "critical" },
];

export const RISK_TREND: readonly RiskTrendPoint[] = [
  { date: "2026-07-10", label: "07/10", high: 1, medium: 5, low: 13 },
  { date: "2026-07-11", label: "07/11", high: 0, medium: 4, low: 15 },
  { date: "2026-07-12", label: "07/12", high: 1, medium: 3, low: 10 },
  { date: "2026-07-13", label: "07/13", high: 2, medium: 7, low: 17 },
  { date: "2026-07-14", label: "07/14", high: 0, medium: 5, low: 19 },
  { date: "2026-07-15", label: "07/15", high: 1, medium: 6, low: 16 },
  { date: "2026-07-16", label: "07/16", high: 1, medium: 4, low: 12 },
];

export const RECENT_CHANGES: readonly RecentChange[] = [
  {
    id: "CHG-20260716-1842",
    title: "支付网关灰度发布 v4.18.2",
    service: "支付网关",
    source: "发布",
    risk: "中风险",
    status: "已完成",
    tone: "healthy",
    changedAt: "2026-07-16T10:18:00+08:00",
  },
  {
    id: "CHG-20260716-1819",
    title: "订单超时阈值 8s → 6s",
    service: "订单编排",
    source: "配置",
    risk: "高风险",
    status: "监控中",
    tone: "warning",
    changedAt: "2026-07-16T09:42:00+08:00",
  },
  {
    id: "CHG-20260716-1797",
    title: "member_profile 新增索引",
    service: "会员中心",
    source: "数据库",
    risk: "低风险",
    status: "已完成",
    tone: "healthy",
    changedAt: "2026-07-16T08:56:00+08:00",
  },
  {
    id: "CHG-20260715-1744",
    title: "结算服务回滚至 v2.9.7",
    service: "结算服务",
    source: "发布",
    risk: "高风险",
    status: "已回滚",
    tone: "critical",
    changedAt: "2026-07-15T22:31:00+08:00",
  },
];

export const ATTENTION_ITEMS: readonly AttentionItem[] = [
  {
    title: "订单编排延迟仍高于基线",
    detail: "配置变更后 P95 延迟为 820ms，高于近 7 天基线 17%。",
    meta: "关联 CHG-20260716-1819",
    tone: "warning",
  },
  {
    title: "结算服务回滚待补充复盘",
    detail: "回滚已恢复流量，但失败原因和验证证据尚未完整归档。",
    meta: "负责人：周可 · 截止 16:00",
    tone: "critical",
  },
  {
    title: "数据库审计同步延迟",
    detail: "当前同步延迟 38 秒，未超过 60 秒告警阈值。",
    meta: "数据源：db-audit-prod",
    tone: "info",
  },
];

export const INCIDENTS: readonly IncidentRecord[] = [
  {
    id: "INC-20260716-003",
    title: "订单创建接口 P95 延迟升高",
    priority: "P2",
    status: "处理中",
    tone: "warning",
    service: "订单编排",
    owner: "陈曦",
    startedAt: "2026-07-16T09:51:00+08:00",
    impact: "约 6.8% 请求超过 1 秒，暂无失败订单",
    linkedChanges: ["CHG-20260716-1819"],
  },
  {
    id: "INC-20260715-011",
    title: "结算任务消费积压",
    priority: "P2",
    status: "监控中",
    tone: "info",
    service: "结算服务",
    owner: "周可",
    startedAt: "2026-07-15T22:12:00+08:00",
    impact: "126 笔结算延迟，已全部补偿完成",
    linkedChanges: ["CHG-20260715-1744", "CHG-20260715-1731"],
  },
  {
    id: "INC-20260714-006",
    title: "会员查询缓存命中率下降",
    priority: "P3",
    status: "已恢复",
    tone: "healthy",
    service: "会员中心",
    owner: "赵敏",
    startedAt: "2026-07-14T14:26:00+08:00",
    impact: "查询延迟短时升高，未影响登录成功率",
    linkedChanges: ["CHG-20260714-1598"],
  },
  {
    id: "INC-20260712-002",
    title: "支付回调重复消费",
    priority: "P1",
    status: "已关闭",
    tone: "neutral",
    service: "支付网关",
    owner: "林致远",
    startedAt: "2026-07-12T03:18:00+08:00",
    impact: "43 条重复消息触发幂等保护，无资金损失",
    linkedChanges: ["CHG-20260712-1226"],
  },
];

export const SERVICES: readonly ServiceRecord[] = [
  {
    name: "支付网关",
    description: "统一支付路由、签名校验与回调处理",
    owner: "林致远 · 支付平台",
    environment: "生产环境 · 12 实例",
    health: "健康",
    tone: "healthy",
    availability: "99.99%",
    activeIncidents: 0,
    recentChanges: 18,
  },
  {
    name: "订单编排",
    description: "订单创建、履约状态编排与超时管理",
    owner: "陈曦 · 订单中心",
    environment: "生产环境 · 16 实例",
    health: "降级",
    tone: "warning",
    availability: "99.92%",
    activeIncidents: 1,
    recentChanges: 23,
  },
  {
    name: "结算服务",
    description: "商户日切、清分与对账任务处理",
    owner: "周可 · 财务平台",
    environment: "生产环境 · 8 实例",
    health: "观察中",
    tone: "info",
    availability: "99.95%",
    activeIncidents: 1,
    recentChanges: 12,
  },
  {
    name: "会员中心",
    description: "会员档案、权益与等级计算",
    owner: "赵敏 · 会员系统",
    environment: "生产环境 · 10 实例",
    health: "健康",
    tone: "healthy",
    availability: "99.98%",
    activeIncidents: 0,
    recentChanges: 9,
  },
  {
    name: "库存中心",
    description: "库存预占、扣减与跨仓调拨",
    owner: "顾然 · 供应链",
    environment: "生产环境 · 14 实例",
    health: "健康",
    tone: "healthy",
    availability: "99.97%",
    activeIncidents: 0,
    recentChanges: 15,
  },
];

export const SOURCE_CONNECTIONS: readonly SourceConnection[] = [
  {
    name: "发布流水线",
    category: "发布变更",
    provider: "Argo CD · prod-cluster",
    status: "运行正常",
    tone: "healthy",
    lastSync: "2026-07-16T10:31:42+08:00",
    latency: "4 秒",
    records24h: 37,
    coverage: "28 / 28 服务",
  },
  {
    name: "配置中心",
    category: "配置变更",
    provider: "Apollo · production",
    status: "运行正常",
    tone: "healthy",
    lastSync: "2026-07-16T10:31:55+08:00",
    latency: "2 秒",
    records24h: 21,
    coverage: "16 / 16 命名空间",
  },
  {
    name: "数据库审计",
    category: "数据库变更",
    provider: "DMS · db-audit-prod",
    status: "同步延迟",
    tone: "warning",
    lastSync: "2026-07-16T10:31:19+08:00",
    latency: "38 秒",
    records24h: 14,
    coverage: "9 / 9 数据库",
  },
];
