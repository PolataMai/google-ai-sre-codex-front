import { AppShell } from "./components/AppShell";
import {
  ATTENTION_ITEMS,
  OVERVIEW_METRICS,
  RECENT_CHANGES,
  RISK_TREND,
} from "./operations-data";
import { createPageMetadata } from "./page-metadata";

export const metadata = createPageMetadata(
  "运行概览 · OpsPilot",
  "掌握生产运行状态、变更风险和需要关注的运维事项。",
);

export default function OverviewPage() {
  return (
    <AppShell activePath="/">
      <main className="operations-main">
        <header className="page-header">
          <div>
            <p className="page-header__eyebrow">OPERATIONS OVERVIEW</p>
            <h1>运行概览</h1>
            <p>掌握生产运行状态、变更风险和需要关注的运维事项。</p>
          </div>
          <div className="page-header__sync">
            <span className="status-dot" data-tone="healthy" aria-hidden="true" />
            <span>生产数据已同步</span>
            <time dateTime="2026-07-16T10:32:00+08:00">07/16 10:32</time>
          </div>
        </header>

        <dl className="metric-grid" aria-label="运行指标">
          {OVERVIEW_METRICS.map((metric) => (
            <div key={metric.label} data-tone={metric.tone}>
              <dt>{metric.label}</dt>
              <dd>{metric.value}</dd>
              <p>{metric.detail}</p>
            </div>
          ))}
        </dl>

        <div className="panel-grid panel-grid--overview">
          <section className="data-panel" aria-labelledby="risk-trend-title">
            <div className="data-panel__heading">
              <div>
                <p>CHANGE RISK</p>
                <h2 id="risk-trend-title">风险趋势</h2>
              </div>
              <div className="risk-legend" aria-label="风险图例">
                <span data-tone="critical">高</span>
                <span data-tone="warning">中</span>
                <span data-tone="healthy">低</span>
              </div>
            </div>
            <div
              className="risk-trend"
              role="img"
              aria-label="近 7 天变更总数柱状图，完整风险分级数据见后表"
            >
              {RISK_TREND.map((point) => (
                <div className="risk-trend__point" key={point.date}>
                  <div className="risk-trend__bar" aria-hidden="true">
                    <span data-tone="critical" style={{ height: `${point.high * 8}px` }} />
                    <span data-tone="warning" style={{ height: `${point.medium * 4}px` }} />
                    <span data-tone="healthy" style={{ height: `${point.low * 3}px` }} />
                  </div>
                  <strong>{point.high + point.medium + point.low}</strong>
                  <time dateTime={point.date}>{point.label}</time>
                </div>
              ))}
            </div>
            <table className="sr-only" aria-label="风险趋势明细">
              <caption>近 7 天每日高、中、低风险变更数量</caption>
              <thead>
                <tr><th>日期</th><th>高风险</th><th>中风险</th><th>低风险</th><th>总数</th></tr>
              </thead>
              <tbody>
                {RISK_TREND.map((point) => (
                  <tr key={point.date}>
                    <th scope="row">{point.label}</th>
                    <td>{point.high}</td>
                    <td>{point.medium}</td>
                    <td>{point.low}</td>
                    <td>{point.high + point.medium + point.low}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="data-panel" aria-labelledby="attention-title">
            <div className="data-panel__heading">
              <div>
                <p>ATTENTION</p>
                <h2 id="attention-title">需要关注</h2>
              </div>
              <span className="panel-count">{ATTENTION_ITEMS.length} 项</span>
            </div>
            <ul className="attention-list">
              {ATTENTION_ITEMS.map((item) => (
                <li key={item.title}>
                  <span className="status-dot" data-tone={item.tone} aria-hidden="true" />
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                    <span>{item.meta}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="data-panel" aria-labelledby="recent-changes-title">
          <div className="data-panel__heading">
            <div>
              <p>LATEST ACTIVITY</p>
              <h2 id="recent-changes-title">最近变更</h2>
            </div>
            <span className="panel-count">近 24 小时</span>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr><th>变更</th><th>服务</th><th>来源</th><th>风险</th><th>状态</th><th>发生时间</th></tr>
              </thead>
              <tbody>
                {RECENT_CHANGES.map((change) => (
                  <tr key={change.id}>
                    <td><strong>{change.title}</strong><span>{change.id}</span></td>
                    <td>{change.service}</td>
                    <td>{change.source}</td>
                    <td>{change.risk}</td>
                    <td><span className="status-badge" data-tone={change.tone}>{change.status}</span></td>
                    <td><time dateTime={change.changedAt}>{change.changedAt.slice(5, 16).replace("T", " ")}</time></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </AppShell>
  );
}
