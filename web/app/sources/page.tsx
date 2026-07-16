import type { Metadata } from "next";
import { AppShell } from "../components/AppShell";

export const metadata: Metadata = {
  title: "数据源 · OpsPilot",
};

export default function SourcesPage() {
  return (
    <AppShell activePath="/sources">
      <main className="operations-main">
        <header className="page-header">
          <p className="page-header__eyebrow">SOURCE HEALTH</p>
          <h1>数据源</h1>
          <p>监控发布、配置和数据库变更源的连接与同步状态。</p>
        </header>
      </main>
    </AppShell>
  );
}
