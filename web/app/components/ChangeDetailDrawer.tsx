"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ChangeRecord, ChangeStatus, Environment, RiskLevel } from "../change-source";
import { SOURCE_LABELS, SourceMark } from "./SourceMark";

const STATUS_LABELS: Record<ChangeStatus, string> = {
  success: "成功",
  in_progress: "进行中",
  failed: "失败",
  rolled_back: "已回滚",
};

const RISK_LABELS: Record<RiskLevel, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

const ENVIRONMENT_LABELS: Record<Environment, string> = {
  production: "生产",
  staging: "预发",
  test: "测试",
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "Asia/Shanghai",
});

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export interface ChangeDetailDrawerProps {
  record: ChangeRecord;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onClose(): void;
}

interface DetailRowProps {
  term: string;
  children: React.ReactNode;
}

function DetailRow({ term, children }: DetailRowProps) {
  return (
    <div className="detail-drawer__row">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SourceDetails({ record }: { record: ChangeRecord }) {
  switch (record.sourceType) {
    case "release":
      return (
        <dl>
          <DetailRow term="变更前版本">{record.details.previousVersion}</DetailRow>
          <DetailRow term="目标版本">{record.details.version}</DetailRow>
          <DetailRow term="构建号">{record.details.buildNumber}</DetailRow>
          <DetailRow term="提交摘要">{record.details.commitSummary}</DetailRow>
          <DetailRow term="部署策略">{record.details.strategy}</DetailRow>
          <DetailRow term="实例完成度">
            {record.details.completedInstances} / {record.details.totalInstances}
          </DetailRow>
          <DetailRow term="持续时间">{record.details.durationMinutes} 分钟</DetailRow>
        </dl>
      );
    case "config":
      return (
        <dl>
          <DetailRow term="配置键">{record.details.configKey}</DetailRow>
          <DetailRow term="命名空间">{record.details.namespace}</DetailRow>
          <DetailRow term="变更前值">
            <code>{record.details.previousValue}</code>
          </DetailRow>
          <DetailRow term="变更后值">
            <code>{record.details.currentValue}</code>
          </DetailRow>
          <DetailRow term="作用范围">{record.details.scope}</DetailRow>
          <DetailRow term="热更新">{record.details.hotReload ? "是" : "否"}</DetailRow>
        </dl>
      );
    case "database":
      return (
        <dl>
          <DetailRow term="数据库">{record.details.database}</DetailRow>
          <DetailRow term="Schema">{record.details.schema}</DetailRow>
          <DetailRow term="对象">{record.details.object}</DetailRow>
          <DetailRow term="SQL 类型">{record.details.sqlType}</DetailRow>
          <DetailRow term="SQL 摘要">
            <code>{record.details.sqlSummary}</code>
          </DetailRow>
          <DetailRow term="执行时长">{record.details.durationMs.toLocaleString("zh-CN")} ms</DetailRow>
          <DetailRow term="影响行数">{record.details.affectedRows.toLocaleString("zh-CN")}</DetailRow>
          <DetailRow term="审核单号">{record.details.approvalTicket}</DetailRow>
        </dl>
      );
  }

  const exhaustiveRecord: never = record;
  return exhaustiveRecord;
}

export function ChangeDetailDrawer({
  record,
  returnFocusRef,
  onClose,
}: ChangeDetailDrawerProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const fallbackFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const returnFocus = returnFocusRef.current ?? fallbackFocus;
    const previousBodyOverflow = document.body.style.overflow;
    const backgroundRegions = Array.from(
      document.querySelectorAll<HTMLElement>(".sidebar, #change-main"),
    ).map((element) => ({ element, inert: element.inert }));

    document.body.style.overflow = "hidden";
    for (const { element } of backgroundRegions) {
      element.inert = true;
    }
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }

      const controls = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );

      if (controls.length === 0) {
        event.preventDefault();
        closeButtonRef.current?.focus();
        return;
      }

      const first = controls[0];
      const last = controls[controls.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      for (const { element, inert } of backgroundRegions) {
        element.inert = inert;
      }
      returnFocus?.focus();
    };
  }, [onClose, returnFocusRef]);

  const titleId = `change-detail-title-${record.id}`;
  const summaryId = `change-detail-summary-${record.id}`;
  const recordId = record.id;

  async function copyRecordId() {
    try {
      await navigator.clipboard.writeText(recordId);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="detail-drawer__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        ref={dialogRef}
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
      >
        <header className="detail-drawer__header">
          <div>
            <SourceMark sourceType={record.sourceType} sourceName={record.sourceName} />
            <h2 id={titleId}>{record.title}</h2>
          </div>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label="关闭变更详情">
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="detail-drawer__body">
          <p id={summaryId}>{record.summary}</p>
          <div className="detail-drawer__badges">
            <span>类型：{SOURCE_LABELS[record.sourceType]}</span>
            <span data-status={record.status}>状态：{STATUS_LABELS[record.status]}</span>
            <span data-risk={record.riskLevel}>风险：{RISK_LABELS[record.riskLevel]}</span>
          </div>

          <section aria-labelledby="change-common-details">
            <h3 id="change-common-details">变更信息</h3>
            <dl>
              <DetailRow term="变更编号">
                <code>{record.id}</code>
                <button type="button" onClick={copyRecordId}>
                  复制编号
                </button>
                <span role="status" aria-live="polite">
                  {copied ? "已复制" : ""}
                </span>
              </DetailRow>
              <DetailRow term="项目">{record.project}</DetailRow>
              <DetailRow term="服务">{record.service}</DetailRow>
              <DetailRow term="环境">{ENVIRONMENT_LABELS[record.environment]}</DetailRow>
              <DetailRow term="来源系统">{record.sourceName}</DetailRow>
              <DetailRow term="操作者">{record.operator}</DetailRow>
              <DetailRow term="发生时间">
                <time dateTime={record.occurredAt}>
                  {DATE_TIME_FORMATTER.format(new Date(record.occurredAt))}
                </time>
              </DetailRow>
              <DetailRow term="来源引用">
                <code>{record.sourceRef}</code>
              </DetailRow>
            </dl>
          </section>

          <section aria-labelledby="change-impact-details">
            <h3 id="change-impact-details">影响范围</h3>
            <ul>
              {record.affectedResources.map((resource) => (
                <li key={resource}>
                  <code>{resource}</code>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="change-source-details">
            <h3 id="change-source-details">{SOURCE_LABELS[record.sourceType]}详情</h3>
            <SourceDetails record={record} />
          </section>

          <button type="button" disabled aria-disabled="true">
            查看来源记录（即将开放）
          </button>
        </div>
      </aside>
    </div>
  );
}
