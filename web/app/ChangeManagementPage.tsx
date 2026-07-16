"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ChangeQuery,
  ChangeRecord,
  ChangeSearchResult,
  ChangeSourceAdapter,
  ChangeSourceType,
} from "./change-source";
import { mockChangeSourceAdapter } from "./change-source";
import { summarizeChanges } from "./change-utils";
import { ChangeDetailDrawer } from "./components/ChangeDetailDrawer";
import { ChangeFilters } from "./components/ChangeFilters";
import { ChangeTimeline } from "./components/ChangeTimeline";
import { SOURCE_LABELS } from "./components/SourceMark";

const PROJECTS = ["支付平台", "订单中心", "会员系统"];

const INITIAL_QUERY: ChangeQuery = {
  project: "all",
  range: "7d",
  keyword: "",
  sourceTypes: [],
  environments: [],
  risks: [],
  statuses: [],
};

const SYNC_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Shanghai",
});

interface ChangeManagementPageProps {
  adapter?: ChangeSourceAdapter;
}

interface ChangeRequestToken {
  adapter: ChangeSourceAdapter;
  query: ChangeQuery;
  retryVersion: number;
}

export function ChangeManagementPage({
  adapter = mockChangeSourceAdapter,
}: ChangeManagementPageProps) {
  const [query, setQuery] = useState<ChangeQuery>(INITIAL_QUERY);
  const [result, setResult] = useState<ChangeSearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<ChangeRecord | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const requestToken = useMemo<ChangeRequestToken>(
    () => ({ adapter, query, retryVersion }),
    [adapter, query, retryVersion],
  );
  const [settledRequestToken, setSettledRequestToken] = useState<ChangeRequestToken | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selectedTriggerRef = useRef<HTMLButtonElement | null>(null);
  const selectedRecordRef = useRef<ChangeRecord | null>(null);
  const loading = settledRequestToken !== requestToken;
  const visibleResult = !loading && !error ? result : null;

  useEffect(() => {
    let active = true;

    adapter.search(query).then(
      (nextResult) => {
        if (!active) {
          return;
        }

        setResult(nextResult);
        setError(null);
        setSettledRequestToken(requestToken);

        const currentSelectedRecord = selectedRecordRef.current;
        if (
          currentSelectedRecord &&
          !nextResult.records.some((record) => record.id === currentSelectedRecord.id)
        ) {
          selectedRecordRef.current = null;
          setSelectedRecord(null);
          setNotice("所选变更已不在当前查询结果中，详情已关闭。");
        }
      },
      (reason: unknown) => {
        if (!active) {
          return;
        }

        setError(reason instanceof Error ? reason.message : "变更数据查询失败");
        setSettledRequestToken(requestToken);
      },
    );

    return () => {
      active = false;
    };
  }, [adapter, query, requestToken]);

  const summary = useMemo(
    () => (visibleResult ? summarizeChanges(visibleResult.records) : null),
    [visibleResult],
  );

  const unavailableSources = useMemo(
    () =>
      visibleResult
        ? (Object.entries(visibleResult.sourceHealth) as Array<
            [ChangeSourceType, ChangeSearchResult["sourceHealth"][ChangeSourceType]]
          >)
            .filter(([, health]) => health === "unavailable")
            .map(([source]) => SOURCE_LABELS[source])
        : [],
    [visibleResult],
  );

  const closeDrawer = useCallback(() => {
    selectedRecordRef.current = null;
    setSelectedRecord(null);
  }, []);

  function selectRecord(record: ChangeRecord, trigger: HTMLButtonElement) {
    selectedTriggerRef.current = trigger;
    selectedRecordRef.current = record;
    setNotice(null);
    setSelectedRecord(record);
  }

  return (
    <div className="change-shell">
      <aside className="sidebar">
        <div className="sidebar__brand" aria-label="OpsPilot">
          <span aria-hidden="true">OP</span>
          <strong>OpsPilot</strong>
        </div>
        <nav aria-label="主导航">
          <ul>
            <li>概览</li>
            <li>事故调查</li>
            <li aria-current="page">变更中心</li>
            <li>服务目录</li>
            <li>数据源</li>
          </ul>
        </nav>
        <div className="sidebar__account">
          <span className="sidebar__avatar" aria-hidden="true">林</span>
          <span>林致远 · SRE</span>
          <span>系统连接正常</span>
        </div>
      </aside>

      <main className="change-main" id="change-main">
        <header className="change-header">
          <div>
            <p className="change-header__eyebrow">READ-ONLY CHANGE INTELLIGENCE</p>
            <h1>变更中心</h1>
            <p>统一查询发布、配置和数据库变更，快速还原每一次生产变化。</p>
          </div>
          <div className="change-header__sync" aria-live="polite">
            <span>{loading ? "正在同步" : error ? "同步失败" : "数据已同步"}</span>
            {visibleResult ? (
              <time dateTime={visibleResult.syncedAt}>
                {SYNC_TIME_FORMATTER.format(new Date(visibleResult.syncedAt))}
              </time>
            ) : (
              <span>{error ? "请重新加载" : "等待最新结果"}</span>
            )}
          </div>
        </header>

        <section className="change-summary" aria-labelledby="change-summary-title">
          <h2 id="change-summary-title">当前查询概览</h2>
          <dl>
            <div>
              <dt>变更总数</dt>
              <dd>{summary?.total ?? "—"}</dd>
            </div>
            <div>
              <dt>高风险变更</dt>
              <dd>{summary?.highRisk ?? "—"}</dd>
            </div>
            <div>
              <dt>失败或已回滚</dt>
              <dd>{summary?.failedOrRolledBack ?? "—"}</dd>
            </div>
            <div>
              <dt>涉及服务</dt>
              <dd>{summary?.affectedServices ?? "—"}</dd>
            </div>
          </dl>
        </section>

        <ChangeFilters
          query={query}
          projects={PROJECTS}
          resultCount={visibleResult?.records.length ?? 0}
          resultStatus={loading ? "loading" : error ? "error" : "ready"}
          onChange={setQuery}
          onReset={() => setQuery(INITIAL_QUERY)}
        />

        {notice ? (
          <p className="change-notice" role="status" aria-live="polite">
            {notice}
          </p>
        ) : null}

        {unavailableSources.length > 0 ? (
          <section className="change-warning" role="status" aria-live="polite">
            <h2>部分数据源暂不可用</h2>
            <p>
              {unavailableSources.join("、")}变更暂未返回；当前结果仍保留其他健康来源的数据。
            </p>
          </section>
        ) : null}

        <section className="change-results" aria-labelledby="change-results-title">
          <div className="change-results__heading">
            <div>
              <p>UNIFIED TIMELINE</p>
              <h2 id="change-results-title">统一变更时间线</h2>
            </div>
            <span>{visibleResult?.records.length ?? 0} 条记录</span>
          </div>

          {loading ? (
            <div
              className="change-loading"
              role="status"
              aria-live="polite"
              aria-busy="true"
              aria-atomic="true"
            >
              <div className="change-loading__intro" aria-hidden="true">
                <span />
                <span />
              </div>
              <div className="change-loading__skeleton" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <p className="sr-only">正在查询变更记录</p>
            </div>
          ) : error ? (
            <div className="change-error" role="alert">
              <h3>暂时无法查询变更</h3>
              <p>查询条件已保留。请稍后重新加载。</p>
              <button type="button" onClick={() => setRetryVersion((version) => version + 1)}>
                重新加载
              </button>
            </div>
          ) : visibleResult && visibleResult.records.length === 0 ? (
            <div className="change-empty">
              <h3>没有匹配的变更记录</h3>
              <p>请调整当前筛选条件，或一键清空后查看全部变更。</p>
              <button type="button" onClick={() => setQuery(INITIAL_QUERY)}>
                清空筛选
              </button>
            </div>
          ) : visibleResult ? (
            <ChangeTimeline records={visibleResult.records} onSelect={selectRecord} />
          ) : null}
        </section>
      </main>

      {selectedRecord ? (
        <ChangeDetailDrawer
          key={selectedRecord.id}
          record={selectedRecord}
          returnFocusRef={selectedTriggerRef}
          onClose={closeDrawer}
        />
      ) : null}
    </div>
  );
}
