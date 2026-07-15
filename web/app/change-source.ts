import { filterChanges } from "./change-utils.ts";

export type ChangeSourceType = "release" | "config" | "database";
export type ChangeStatus = "success" | "in_progress" | "failed" | "rolled_back";
export type RiskLevel = "high" | "medium" | "low";
export type Environment = "production" | "staging" | "test";
export type TimeRange = "24h" | "7d" | "30d";

export interface ChangeQuery {
  project: string;
  range: TimeRange;
  keyword: string;
  sourceTypes: ChangeSourceType[];
  environments: Environment[];
  risks: RiskLevel[];
  statuses: ChangeStatus[];
}

export interface ChangeRecordBase {
  id: string;
  sourceType: ChangeSourceType;
  sourceName: string;
  project: string;
  service: string;
  environment: Environment;
  title: string;
  summary: string;
  occurredAt: string;
  operator: string;
  status: ChangeStatus;
  riskLevel: RiskLevel;
  affectedResources: string[];
  sourceRef: string;
}

export interface ReleaseDetails {
  previousVersion: string;
  version: string;
  buildNumber: string;
  commitSummary: string;
  strategy: string;
  completedInstances: number;
  totalInstances: number;
  durationMinutes: number;
}

export interface ConfigDetails {
  configKey: string;
  namespace: string;
  previousValue: string;
  currentValue: string;
  scope: string;
  hotReload: boolean;
}

export interface DatabaseDetails {
  database: string;
  schema: string;
  object: string;
  sqlType: string;
  sqlSummary: string;
  durationMs: number;
  affectedRows: number;
  approvalTicket: string;
}

export type ChangeRecord =
  | (ChangeRecordBase & { sourceType: "release"; details: ReleaseDetails })
  | (ChangeRecordBase & { sourceType: "config"; details: ConfigDetails })
  | (ChangeRecordBase & { sourceType: "database"; details: DatabaseDetails });

export interface ChangeSearchResult {
  records: ChangeRecord[];
  syncedAt: string;
  sourceHealth: Record<ChangeSourceType, "healthy" | "unavailable">;
}

export interface ChangeSourceAdapter {
  search(query: ChangeQuery): Promise<ChangeSearchResult>;
}

export const MOCK_CHANGES: ChangeRecord[] = [
  {
    id: "CHG-20260715-001",
    sourceType: "release",
    sourceName: "Argo Rollouts",
    project: "支付平台",
    service: "payment-gateway",
    environment: "production",
    title: "支付网关灰度发布 v4.18.0",
    summary: "扩大发卡行路由缓存并优化跨境支付超时策略。",
    occurredAt: "2026-07-15T09:30:00+08:00",
    operator: "林致远",
    status: "success",
    riskLevel: "high",
    affectedResources: ["deployment/payment-gateway", "service/payment-gateway"],
    sourceRef: "rollout/payment-gateway-4.18.0",
    details: {
      previousVersion: "v4.17.3",
      version: "v4.18.0",
      buildNumber: "build-8421",
      commitSummary: "feat: tune issuer routing cache and retry budget",
      strategy: "10% → 30% → 100% 灰度发布",
      completedInstances: 24,
      totalInstances: 24,
      durationMinutes: 18,
    },
  },
  {
    id: "CHG-20260715-002",
    sourceType: "config",
    sourceName: "Apollo",
    project: "支付平台",
    service: "wallet-service",
    environment: "production",
    title: "钱包渠道路由配置调整",
    summary: "提升银联快捷支付主路由优先级并保留自动降级策略。",
    occurredAt: "2026-07-15T08:20:00+08:00",
    operator: "周雨珊",
    status: "success",
    riskLevel: "high",
    affectedResources: ["wallet-service", "unionpay-channel"],
    sourceRef: "apollo/payment-prod/wallet.channel.routing",
    details: {
      configKey: "wallet.channel.routing",
      namespace: "payment-prod",
      previousValue: "unionpay:80, fallback:20",
      currentValue: "unionpay:90, fallback:10",
      scope: "wallet-service / production",
      hotReload: true,
    },
  },
  {
    id: "CHG-20260715-003",
    sourceType: "database",
    sourceName: "DMS",
    project: "订单中心",
    service: "order-core",
    environment: "production",
    title: "订单索引在线创建失败",
    summary: "为待支付订单查询增加联合索引，执行窗口内因锁等待超时终止。",
    occurredAt: "2026-07-15T06:40:00+08:00",
    operator: "陈默",
    status: "failed",
    riskLevel: "high",
    affectedResources: ["mysql-order-primary", "orders"],
    sourceRef: "DMS-20260715-1842",
    details: {
      database: "order_center",
      schema: "order_prod",
      object: "orders",
      sqlType: "CREATE INDEX",
      sqlSummary: "CREATE INDEX idx_orders_status_created_at ON orders(status, created_at)",
      durationMs: 28640,
      affectedRows: 0,
      approvalTicket: "DBA-48216",
    },
  },
  {
    id: "CHG-20260714-004",
    sourceType: "release",
    sourceName: "Jenkins",
    project: "会员系统",
    service: "member-profile",
    environment: "staging",
    title: "会员画像服务预发部署",
    summary: "验证标签聚合任务的并发控制和画像回填逻辑。",
    occurredAt: "2026-07-14T17:10:00+08:00",
    operator: "方可欣",
    status: "in_progress",
    riskLevel: "medium",
    affectedResources: ["deployment/member-profile-staging"],
    sourceRef: "jenkins/member-profile/316",
    details: {
      previousVersion: "v2.9.1-rc.2",
      version: "v2.10.0-rc.1",
      buildNumber: "316",
      commitSummary: "perf: bound tag aggregation concurrency",
      strategy: "滚动更新",
      completedInstances: 3,
      totalInstances: 6,
      durationMinutes: 7,
    },
  },
  {
    id: "CHG-20260714-005",
    sourceType: "config",
    sourceName: "Nacos",
    project: "订单中心",
    service: "inventory-reservation",
    environment: "staging",
    title: "库存预占超时时间延长",
    summary: "配合大促压测，将预发库存预占超时由 2 秒调整为 3 秒。",
    occurredAt: "2026-07-14T12:30:00+08:00",
    operator: "蒋思齐",
    status: "success",
    riskLevel: "low",
    affectedResources: ["inventory-reservation-staging"],
    sourceRef: "nacos/order-staging/inventory.reserve.timeout",
    details: {
      configKey: "inventory.reserve.timeout",
      namespace: "order-staging",
      previousValue: "2000ms",
      currentValue: "3000ms",
      scope: "inventory-reservation / staging",
      hotReload: true,
    },
  },
  {
    id: "CHG-20260713-006",
    sourceType: "database",
    sourceName: "Flyway",
    project: "支付平台",
    service: "settlement-worker",
    environment: "test",
    title: "结算批次字段迁移回滚",
    summary: "测试环境字段扩容校验未通过，迁移已自动回滚。",
    occurredAt: "2026-07-13T11:00:00+08:00",
    operator: "宋元嘉",
    status: "rolled_back",
    riskLevel: "medium",
    affectedResources: ["mysql-settlement-test", "settlement_batch"],
    sourceRef: "flyway/V20260713_1100",
    details: {
      database: "settlement_test",
      schema: "settlement",
      object: "settlement_batch",
      sqlType: "ALTER TABLE",
      sqlSummary: "ALTER TABLE settlement_batch MODIFY COLUMN external_ref VARCHAR(128)",
      durationMs: 4120,
      affectedRows: 18420,
      approvalTicket: "DBA-48172",
    },
  },
  {
    id: "CHG-20260710-007",
    sourceType: "release",
    sourceName: "Argo Rollouts",
    project: "订单中心",
    service: "order-query",
    environment: "production",
    title: "订单查询服务发布回滚",
    summary: "新缓存键格式导致部分历史订单未命中，发布已回退。",
    occurredAt: "2026-07-10T14:00:00+08:00",
    operator: "韩朔",
    status: "rolled_back",
    riskLevel: "high",
    affectedResources: ["deployment/order-query", "redis/order-cache"],
    sourceRef: "rollout/order-query-3.7.0",
    details: {
      previousVersion: "v3.6.4",
      version: "v3.7.0",
      buildNumber: "build-6290",
      commitSummary: "refactor: normalize order cache keys",
      strategy: "20% 金丝雀发布",
      completedInstances: 2,
      totalInstances: 10,
      durationMinutes: 11,
    },
  },
  {
    id: "CHG-20260708-008",
    sourceType: "config",
    sourceName: "Apollo",
    project: "会员系统",
    service: "points-engine",
    environment: "test",
    title: "积分活动倍率配置校验失败",
    summary: "测试环境活动倍率格式不符合规则，配置发布未生效。",
    occurredAt: "2026-07-08T10:15:00+08:00",
    operator: "许清禾",
    status: "failed",
    riskLevel: "medium",
    affectedResources: ["points-engine-test"],
    sourceRef: "apollo/member-test/points.campaign.multiplier",
    details: {
      configKey: "points.campaign.multiplier",
      namespace: "member-test",
      previousValue: "summer=2",
      currentValue: "summer=2x",
      scope: "points-engine / test",
      hotReload: false,
    },
  },
  {
    id: "CHG-20260703-009",
    sourceType: "database",
    sourceName: "DMS",
    project: "会员系统",
    service: "member-account",
    environment: "production",
    title: "清理过期会员登录令牌",
    summary: "按审计规则分批删除超过九十天的失效令牌。",
    occurredAt: "2026-07-03T09:00:00+08:00",
    operator: "陆嘉树",
    status: "success",
    riskLevel: "low",
    affectedResources: ["mysql-member-primary", "login_tokens"],
    sourceRef: "DMS-20260703-1628",
    details: {
      database: "member_core",
      schema: "member_prod",
      object: "login_tokens",
      sqlType: "DELETE",
      sqlSummary: "DELETE FROM login_tokens WHERE expired_at < :retention_cutoff LIMIT 5000",
      durationMs: 9320,
      affectedRows: 4872,
      approvalTicket: "DBA-47893",
    },
  },
  {
    id: "CHG-20260626-010",
    sourceType: "release",
    sourceName: "Jenkins",
    project: "支付平台",
    service: "refund-service",
    environment: "staging",
    title: "退款服务预发版本升级",
    summary: "加入渠道幂等键冲突的可观测性指标。",
    occurredAt: "2026-06-26T16:00:00+08:00",
    operator: "姚岚",
    status: "success",
    riskLevel: "low",
    affectedResources: ["deployment/refund-service-staging"],
    sourceRef: "jenkins/refund-service/778",
    details: {
      previousVersion: "v1.14.0",
      version: "v1.14.1-rc.1",
      buildNumber: "778",
      commitSummary: "chore: expose refund idempotency conflict metrics",
      strategy: "滚动更新",
      completedInstances: 4,
      totalInstances: 4,
      durationMinutes: 9,
    },
  },
  {
    id: "CHG-20260620-011",
    sourceType: "config",
    sourceName: "Nacos",
    project: "订单中心",
    service: "order-notification",
    environment: "production",
    title: "订单通知降级开关开启",
    summary: "高峰期暂时关闭非关键营销短信，核心状态通知保持开启。",
    occurredAt: "2026-06-20T11:00:00+08:00",
    operator: "罗一鸣",
    status: "in_progress",
    riskLevel: "high",
    affectedResources: ["order-notification", "sms-marketing"],
    sourceRef: "nacos/order-prod/notification.marketing.enabled",
    details: {
      configKey: "notification.marketing.enabled",
      namespace: "order-prod",
      previousValue: "true",
      currentValue: "false",
      scope: "order-notification / production",
      hotReload: true,
    },
  },
  {
    id: "CHG-20260616-012",
    sourceType: "database",
    sourceName: "Flyway",
    project: "支付平台",
    service: "risk-control",
    environment: "test",
    title: "风控规则命中表增加来源列",
    summary: "为规则回放补充请求来源字段并完成测试数据回填。",
    occurredAt: "2026-06-16T15:00:00+08:00",
    operator: "顾言川",
    status: "success",
    riskLevel: "medium",
    affectedResources: ["mysql-risk-test", "risk_rule_hits"],
    sourceRef: "flyway/V20260616_1500",
    details: {
      database: "risk_control_test",
      schema: "risk_control",
      object: "risk_rule_hits",
      sqlType: "ALTER TABLE",
      sqlSummary: "ALTER TABLE risk_rule_hits ADD COLUMN request_source VARCHAR(32)",
      durationMs: 2360,
      affectedRows: 12640,
      approvalTicket: "DBA-47281",
    },
  },
];

const MOCK_SYNCED_AT = "2026-07-15T09:35:00+08:00";

export const mockChangeSourceAdapter: ChangeSourceAdapter = {
  async search(query) {
    await new Promise((resolve) => setTimeout(resolve, 350));

    return {
      records: filterChanges(MOCK_CHANGES, query),
      syncedAt: MOCK_SYNCED_AT,
      sourceHealth: {
        release: "healthy",
        config: "healthy",
        database: "healthy",
      },
    };
  },
};
