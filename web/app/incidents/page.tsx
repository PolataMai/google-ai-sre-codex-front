import { AppShell } from "../components/AppShell";
import { INCIDENTS } from "../operations-data";
import { createPageMetadata } from "../page-metadata";

export const metadata = createPageMetadata(
  "事故调查 · OpsPilot",
  "汇总事故状态、影响范围和关联变更，缩短故障定位路径。",
);

export default function IncidentsPage() {
  return (
    <AppShell activePath="/incidents">
      <main className="operations-main">
        <header className="page-header">
          <div>
            <p className="page-header__eyebrow">INCIDENT INVESTIGATION</p>
            <h1>事故调查</h1>
            <p>汇总事故状态、影响范围和关联变更，缩短故障定位路径。</p>
          </div>
          <span className="page-header__context">近 7 天 · 全部服务</span>
        </header>

        <dl className="metric-grid" aria-label="事故指标">
          <div data-tone="warning"><dt>处理中</dt><dd>1</dd><p>P2 · 订单编排</p></div>
          <div data-tone="info"><dt>监控中</dt><dd>1</dd><p>已恢复核心指标</p></div>
          <div data-tone="healthy"><dt>平均恢复时间</dt><dd>26m</dd><p>较上周缩短 9 分钟</p></div>
          <div data-tone="neutral"><dt>变更关联率</dt><dd>100%</dd><p>4 / 4 个事故关联变更</p></div>
        </dl>

        <section className="data-panel" aria-labelledby="incident-list-title">
          <div className="data-panel__heading">
            <div><p>INCIDENT QUEUE</p><h2 id="incident-list-title">事故记录</h2></div>
            <span className="panel-count">{INCIDENTS.length} 个事故</span>
          </div>
          <div className="table-scroll">
            <table className="data-table data-table--incidents">
              <thead>
                <tr><th>事故</th><th>优先级 / 状态</th><th>服务与负责人</th><th>影响</th><th>关联变更</th><th>开始时间</th></tr>
              </thead>
              <tbody>
                {INCIDENTS.map((incident) => (
                  <tr key={incident.id}>
                    <td><strong>{incident.title}</strong><span>{incident.id}</span></td>
                    <td><span className="priority-badge">{incident.priority}</span><span className="status-badge" data-tone={incident.tone}>{incident.status}</span></td>
                    <td><strong>{incident.service}</strong><span>{incident.owner}</span></td>
                    <td>{incident.impact}</td>
                    <td><span className="cell-label">关联变更</span>{incident.linkedChanges.map((change) => <code key={change}>{change}</code>)}</td>
                    <td><time dateTime={incident.startedAt}>{incident.startedAt.slice(5, 16).replace("T", " ")}</time></td>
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
