import type { ChangeQuery, ChangeRecord, TimeRange } from "./change-source.ts";

export interface ChangeDateGroup {
  date: string;
  records: ChangeRecord[];
}

export interface ChangeSummary {
  total: number;
  highRisk: number;
  failedOrRolledBack: number;
  affectedServices: number;
}

const RANGE_MILLISECONDS: Record<TimeRange, number> = {
  "24h": 24 * 60 * 60 * 1_000,
  "7d": 7 * 24 * 60 * 60 * 1_000,
  "30d": 30 * 24 * 60 * 60 * 1_000,
};

const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Shanghai",
});

function shanghaiDateKey(occurredAt: string): string {
  const parts = Object.fromEntries(
    SHANGHAI_DATE_FORMATTER.formatToParts(new Date(occurredAt)).map(({ type, value }) => [
      type,
      value,
    ]),
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
}

function searchableText(record: ChangeRecord): string {
  const commonText = [
    record.id,
    record.sourceName,
    record.project,
    record.service,
    record.environment,
    record.title,
    record.summary,
    record.operator,
    record.status,
    record.riskLevel,
    ...record.affectedResources,
    record.sourceRef,
  ];

  switch (record.sourceType) {
    case "release":
      return [
        ...commonText,
        record.details.previousVersion,
        record.details.version,
        record.details.buildNumber,
        record.details.commitSummary,
      ].join(" ").toLowerCase();
    case "config":
      return [
        ...commonText,
        record.details.configKey,
        record.details.namespace,
        record.details.previousValue,
        record.details.currentValue,
        record.details.scope,
      ].join(" ").toLowerCase();
    case "database":
      return [
        ...commonText,
        record.details.database,
        record.details.schema,
        record.details.object,
        record.details.sqlType,
        record.details.sqlSummary,
      ].join(" ").toLowerCase();
  }
}

export function filterChanges(records: ChangeRecord[], query: ChangeQuery): ChangeRecord[] {
  if (records.length === 0) {
    return [];
  }

  const mockClock = Math.max(...records.map((record) => new Date(record.occurredAt).getTime()));
  const rangeStart = mockClock - RANGE_MILLISECONDS[query.range];
  const keyword = query.keyword.trim().toLowerCase();

  return records
    .filter((record) => {
      const occurredAt = new Date(record.occurredAt).getTime();

      return (
        occurredAt >= rangeStart &&
        occurredAt <= mockClock &&
        (query.project === "all" || record.project === query.project) &&
        (query.sourceTypes.length === 0 || query.sourceTypes.includes(record.sourceType)) &&
        (query.environments.length === 0 || query.environments.includes(record.environment)) &&
        (query.risks.length === 0 || query.risks.includes(record.riskLevel)) &&
        (query.statuses.length === 0 || query.statuses.includes(record.status)) &&
        (keyword === "" || searchableText(record).includes(keyword))
      );
    })
    .sort((left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime());
}

export function groupChangesByDate(records: ChangeRecord[]): ChangeDateGroup[] {
  const groups = new Map<string, ChangeRecord[]>();

  for (const record of [...records].sort(
    (left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime(),
  )) {
    const date = shanghaiDateKey(record.occurredAt);
    const group = groups.get(date);

    if (group) {
      group.push(record);
    } else {
      groups.set(date, [record]);
    }
  }

  return Array.from(groups, ([date, groupRecords]) => ({ date, records: groupRecords }));
}

export function summarizeChanges(records: ChangeRecord[]): ChangeSummary {
  return {
    total: records.length,
    highRisk: records.filter((record) => record.riskLevel === "high").length,
    failedOrRolledBack: records.filter(
      (record) => record.status === "failed" || record.status === "rolled_back",
    ).length,
    affectedServices: new Set(records.map((record) => `${record.project}:${record.service}`)).size,
  };
}
