import type { Metadata } from "next";
import { AppShell } from "./components/AppShell";

export const metadata: Metadata = {
  title: "运行概览 · OpsPilot",
  description: "掌握生产运行状态、变更风险和需要关注的运维事项。",
};

export default function OverviewPage() {
  return (
    <AppShell activePath="/">
      <main className="operations-main">
        <header className="page-header">
          <p className="page-header__eyebrow">OPERATIONS OVERVIEW</p>
          <h1>运行概览</h1>
          <p>掌握生产运行状态、变更风险和需要关注的运维事项。</p>
        </header>
      </main>
    </AppShell>
  );
}
