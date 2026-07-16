import type { Metadata } from "next";
import { AppShell } from "../components/AppShell";

export const metadata: Metadata = {
  title: "事故调查 · OpsPilot",
};

export default function IncidentsPage() {
  return (
    <AppShell activePath="/incidents">
      <main className="operations-main">
        <header className="page-header">
          <p className="page-header__eyebrow">INCIDENT INVESTIGATION</p>
          <h1>事故调查</h1>
          <p>汇总事故状态、影响范围和关联变更，缩短故障定位路径。</p>
        </header>
      </main>
    </AppShell>
  );
}
