import type {
  ChangeQuery,
  ChangeSourceType,
  ChangeStatus,
  Environment,
  RiskLevel,
} from "../change-source";

export interface ChangeFiltersProps {
  query: ChangeQuery;
  projects: string[];
  resultCount: number;
  resultStatus: "loading" | "error" | "ready";
  onChange(next: ChangeQuery): void;
  onReset(): void;
}

const SOURCE_OPTIONS: ReadonlyArray<[ChangeSourceType, string]> = [
  ["release", "发布"],
  ["config", "配置"],
  ["database", "数据库"],
];

const ENVIRONMENT_OPTIONS: ReadonlyArray<[Environment, string]> = [
  ["production", "生产"],
  ["staging", "预发"],
  ["test", "测试"],
];

const RISK_OPTIONS: ReadonlyArray<[RiskLevel, string]> = [
  ["high", "高"],
  ["medium", "中"],
  ["low", "低"],
];

const STATUS_OPTIONS: ReadonlyArray<[ChangeStatus, string]> = [
  ["success", "成功"],
  ["in_progress", "进行中"],
  ["failed", "失败"],
  ["rolled_back", "已回滚"],
];

const RANGE_LABELS: Record<ChangeQuery["range"], string> = {
  "24h": "最近 24 小时",
  "7d": "最近 7 天",
  "30d": "最近 30 天",
};

function toggleValue<T extends string>(values: T[], value: T): T[] {
  return values.includes(value)
    ? values.filter((candidate) => candidate !== value)
    : [...values, value];
}

interface FacetProps<T extends string> {
  legend: string;
  values: T[];
  options: ReadonlyArray<readonly [T, string]>;
  onChange(values: T[]): void;
}

function Facet<T extends string>({
  legend,
  values,
  options,
  onChange,
}: FacetProps<T>) {
  return (
    <fieldset className="change-filter__facet">
      <legend>{legend}</legend>
      <div className="change-filter__options">
        <label>
          <input
            type="checkbox"
            checked={values.length === 0}
            onChange={() => onChange([])}
          />
          <span>全部</span>
        </label>
        {options.map(([value, label]) => (
          <label key={value}>
            <input
              type="checkbox"
              checked={values.includes(value)}
              onChange={() => onChange(toggleValue(values, value))}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ChangeFilters({
  query,
  projects,
  resultCount,
  resultStatus,
  onChange,
  onReset,
}: ChangeFiltersProps) {
  const activeFilters = [
    query.project !== "all"
      ? {
          key: "project",
          label: `项目：${query.project}`,
          remove: () => onChange({ ...query, project: "all" }),
        }
      : null,
    query.range !== "7d"
      ? {
          key: "range",
          label: `时间：${RANGE_LABELS[query.range]}`,
          remove: () => onChange({ ...query, range: "7d" }),
        }
      : null,
    query.keyword
      ? {
          key: "keyword",
          label: `关键词：${query.keyword}`,
          remove: () => onChange({ ...query, keyword: "" }),
        }
      : null,
    ...query.sourceTypes.map((value) => ({
      key: `source-${value}`,
      label: `类型：${SOURCE_OPTIONS.find(([key]) => key === value)?.[1] ?? value}`,
      remove: () =>
        onChange({ ...query, sourceTypes: query.sourceTypes.filter((item) => item !== value) }),
    })),
    ...query.environments.map((value) => ({
      key: `environment-${value}`,
      label: `环境：${ENVIRONMENT_OPTIONS.find(([key]) => key === value)?.[1] ?? value}`,
      remove: () =>
        onChange({ ...query, environments: query.environments.filter((item) => item !== value) }),
    })),
    ...query.risks.map((value) => ({
      key: `risk-${value}`,
      label: `风险：${RISK_OPTIONS.find(([key]) => key === value)?.[1] ?? value}`,
      remove: () => onChange({ ...query, risks: query.risks.filter((item) => item !== value) }),
    })),
    ...query.statuses.map((value) => ({
      key: `status-${value}`,
      label: `状态：${STATUS_OPTIONS.find(([key]) => key === value)?.[1] ?? value}`,
      remove: () =>
        onChange({ ...query, statuses: query.statuses.filter((item) => item !== value) }),
    })),
  ].filter((filter): filter is NonNullable<typeof filter> => filter !== null);

  return (
    <form
      className="change-filters"
      aria-label="变更查询"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="change-filter__primary">
        <label className="change-filter__control">
          <span>项目</span>
          <select
            value={query.project}
            onChange={(event) => onChange({ ...query, project: event.target.value })}
          >
            <option value="all">全部项目</option>
            {projects.map((project) => (
              <option value={project} key={project}>
                {project}
              </option>
            ))}
          </select>
        </label>

        <label className="change-filter__control">
          <span>时间范围</span>
          <select
            value={query.range}
            onChange={(event) =>
              onChange({ ...query, range: event.target.value as ChangeQuery["range"] })
            }
          >
            <option value="24h">最近 24 小时</option>
            <option value="7d">最近 7 天</option>
            <option value="30d">最近 30 天</option>
          </select>
        </label>

        <label className="change-filter__control change-filter__search">
          <span>关键词</span>
          <input
            type="search"
            value={query.keyword}
            placeholder="标题、操作者、版本、配置键或数据库对象"
            onChange={(event) => onChange({ ...query, keyword: event.target.value })}
          />
        </label>
      </div>

      <div className="change-filter__facets">
        <Facet
          legend="变更类型"
          values={query.sourceTypes}
          options={SOURCE_OPTIONS}
          onChange={(sourceTypes) => onChange({ ...query, sourceTypes })}
        />
        <Facet
          legend="环境"
          values={query.environments}
          options={ENVIRONMENT_OPTIONS}
          onChange={(environments) => onChange({ ...query, environments })}
        />
        <Facet
          legend="风险等级"
          values={query.risks}
          options={RISK_OPTIONS}
          onChange={(risks) => onChange({ ...query, risks })}
        />
        <Facet
          legend="状态"
          values={query.statuses}
          options={STATUS_OPTIONS}
          onChange={(statuses) => onChange({ ...query, statuses })}
        />
      </div>

      <div className="change-filter__footer">
        <p aria-live="polite">
          {resultStatus === "loading"
            ? "查询中"
            : resultStatus === "error"
              ? "查询失败"
              : `找到 ${resultCount} 条变更`}
        </p>
        {activeFilters.length > 0 ? (
          <div className="change-filter__active" aria-label="已启用的筛选条件">
            {activeFilters.map((filter) => (
              <button type="button" key={filter.key} onClick={filter.remove}>
                {filter.label}
                <span aria-hidden="true"> ×</span>
                <span className="sr-only">，移除此筛选条件</span>
              </button>
            ))}
            <button type="button" className="change-filter__reset" onClick={onReset}>
              一键清空
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}
