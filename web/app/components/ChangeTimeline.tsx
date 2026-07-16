import type { ChangeRecord, ChangeStatus, Environment, RiskLevel } from "../change-source";
import { groupChangesByDate } from "../change-utils";
import { getSourceLabel, SourceMark } from "./SourceMark";

const STATUS_LABELS: Record<ChangeStatus, string> = {
  success: "成功",
  in_progress: "进行中",
  failed: "失败",
  rolled_back: "已回滚",
};

const RISK_LABELS: Record<RiskLevel, string> = {
  high: "高风险",
  medium: "中风险",
  low: "低风险",
};

const ENVIRONMENT_LABELS: Record<Environment, string> = {
  production: "生产",
  staging: "预发",
  test: "测试",
};

const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Shanghai",
});

const DATE_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  timeZone: "Asia/Shanghai",
});

interface ChangeTimelineProps {
  records: ChangeRecord[];
  onSelect(record: ChangeRecord, trigger: HTMLButtonElement): void;
}

function sourceSummary(record: ChangeRecord) {
  switch (record.sourceType) {
    case "release":
      return `${record.details.previousVersion} → ${record.details.version} · ${record.details.completedInstances}/${record.details.totalInstances} 实例`;
    case "config":
      return `${record.details.configKey} · ${record.details.scope}`;
    case "database":
      return `${record.details.schema}.${record.details.object} · 影响 ${record.details.affectedRows.toLocaleString("zh-CN")} 行`;
  }
}

export function ChangeTimeline({ records, onSelect }: ChangeTimelineProps) {
  const groups = groupChangesByDate(records);

  return (
    <div className="change-timeline" aria-label="统一变更时间线">
      {groups.map((group) => {
        const headingId = `change-date-${group.date}`;

        return (
          <section className="change-timeline__group" aria-labelledby={headingId} key={group.date}>
            <h3 id={headingId}>{DATE_FORMATTER.format(new Date(`${group.date}T12:00:00+08:00`))}</h3>
            <ol>
              {group.records.map((record) => {
                const time = TIME_FORMATTER.format(new Date(record.occurredAt));

                return (
                  <li key={record.id} className="change-timeline__item">
                    <button
                      type="button"
                      className="change-timeline__record w-full"
                      data-risk={record.riskLevel}
                      aria-label={`${getSourceLabel(record.sourceType)}变更，${record.title}，项目 ${record.project}，${STATUS_LABELS[record.status]}，${time}`}
                      onClick={(event) => onSelect(record, event.currentTarget)}
                    >
                      <span className="change-timeline__rail" aria-hidden="true" />
                      <span className="change-timeline__content">
                        <span className="change-timeline__heading">
                          <SourceMark sourceType={record.sourceType} sourceName={record.sourceName} />
                          <span className="change-timeline__title">{record.title}</span>
                          <time dateTime={record.occurredAt}>{time}</time>
                        </span>
                        <span className="change-timeline__summary">{record.summary}</span>
                        <span className="change-timeline__badges">
                          <span data-status={record.status}>状态：{STATUS_LABELS[record.status]}</span>
                          <span data-risk={record.riskLevel}>风险：{RISK_LABELS[record.riskLevel]}</span>
                          <span>环境：{ENVIRONMENT_LABELS[record.environment]}</span>
                          <span>项目：{record.project}</span>
                          <span>操作者：{record.operator}</span>
                        </span>
                        <span className="change-timeline__source-summary">{sourceSummary(record)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
