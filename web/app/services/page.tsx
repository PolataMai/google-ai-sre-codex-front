import { AppShell } from "../components/AppShell";
import { SERVICES } from "../operations-data";
import { createPageMetadata } from "../page-metadata";

export const metadata = createPageMetadata(
  "服务目录 · OpsPilot",
  "统一查看服务归属、运行环境、健康度和近期变更。",
);

export default function ServicesPage() {
  return (
    <AppShell activePath="/services">
      <main className="operations-main">
        <header className="page-header">
          <div>
            <p className="page-header__eyebrow">SERVICE CATALOG</p>
            <h1>服务目录</h1>
            <p>统一查看服务归属、运行环境、健康度和近期变更。</p>
          </div>
          <span className="page-header__context">生产环境 · 核心服务</span>
        </header>

        <dl className="metric-grid" aria-label="服务指标">
          <div data-tone="healthy"><dt>已纳管服务</dt><dd>28</dd><p>核心链路覆盖率 100%</p></div>
          <div data-tone="healthy"><dt>健康服务</dt><dd>26</dd><p>健康度 92.9%</p></div>
          <div data-tone="warning"><dt>降级 / 观察</dt><dd>2</dd><p>订单编排、结算服务</p></div>
          <div data-tone="info"><dt>近 7 天变更</dt><dd>142</dd><p>平均每服务 5.1 次</p></div>
        </dl>

        <section className="data-panel" aria-labelledby="service-list-title">
          <div className="data-panel__heading">
            <div><p>OWNERSHIP &amp; HEALTH</p><h2 id="service-list-title">核心服务</h2></div>
            <span className="panel-count">数据截至 10:32</span>
          </div>
          <div className="table-scroll">
            <table className="data-table data-table--services">
              <thead>
                <tr><th>服务</th><th>负责人</th><th>运行环境</th><th>健康度</th><th>可用性</th><th>活跃事故</th><th>近 7 天变更</th></tr>
              </thead>
              <tbody>
                {SERVICES.map((service) => (
                  <tr key={service.name}>
                    <td><strong>{service.name}</strong><span>{service.description}</span></td>
                    <td>{service.owner}</td>
                    <td>{service.environment}</td>
                    <td><span className="status-badge" data-tone={service.tone}>{service.health}</span></td>
                    <td>{service.availability}</td>
                    <td>{service.activeIncidents}</td>
                    <td>{service.recentChanges}</td>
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
