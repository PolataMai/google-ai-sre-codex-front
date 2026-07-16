import { AppShell } from "../components/AppShell";
import { SOURCE_CONNECTIONS } from "../operations-data";
import { createPageMetadata } from "../page-metadata";

export const metadata = createPageMetadata(
  "数据源 · OpsPilot",
  "监控发布、配置和数据库变更源的连接与同步状态。",
);

export default function SourcesPage() {
  return (
    <AppShell activePath="/sources">
      <main className="operations-main">
        <header className="page-header">
          <div>
            <p className="page-header__eyebrow">SOURCE HEALTH</p>
            <h1>数据源</h1>
            <p>监控发布、配置和数据库变更源的连接与同步状态。</p>
          </div>
          <span className="page-header__context">自动刷新 · 60 秒</span>
        </header>

        <dl className="metric-grid" aria-label="数据源指标">
          <div data-tone="healthy"><dt>已连接</dt><dd>3 / 3</dd><p>全部连接可用</p></div>
          <div data-tone="warning"><dt>存在延迟</dt><dd>1</dd><p>数据库审计 · 38 秒</p></div>
          <div data-tone="info"><dt>24 小时入库</dt><dd>72</dd><p>发布、配置、数据库变更</p></div>
          <div data-tone="healthy"><dt>服务覆盖率</dt><dd>100%</dd><p>28 / 28 个生产服务</p></div>
        </dl>

        <section className="data-panel" aria-labelledby="source-list-title">
          <div className="data-panel__heading">
            <div><p>ADAPTER STATUS</p><h2 id="source-list-title">变更源连接</h2></div>
            <span className="panel-count">最近同步 10:31</span>
          </div>
          <div className="source-grid">
            {SOURCE_CONNECTIONS.map((source) => (
              <article className="source-card" key={source.name}>
                <div className="source-card__heading">
                  <div><span>{source.category}</span><h3>{source.name}</h3><p>{source.provider}</p></div>
                  <span className="status-badge" data-tone={source.tone}>{source.status}</span>
                </div>
                <dl>
                  <div><dt>最近同步</dt><dd><time dateTime={source.lastSync}>{source.lastSync.slice(5, 19).replace("T", " ")}</time></dd></div>
                  <div><dt>同步延迟</dt><dd>{source.latency}</dd></div>
                  <div><dt>24 小时记录</dt><dd>{source.records24h}</dd></div>
                  <div><dt>覆盖范围</dt><dd>{source.coverage}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        </section>
      </main>
    </AppShell>
  );
}
