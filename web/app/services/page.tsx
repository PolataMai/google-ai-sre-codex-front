import type { Metadata } from "next";
import { AppShell } from "../components/AppShell";

export const metadata: Metadata = {
  title: "服务目录 · OpsPilot",
};

export default function ServicesPage() {
  return (
    <AppShell activePath="/services">
      <main className="operations-main">
        <header className="page-header">
          <p className="page-header__eyebrow">SERVICE CATALOG</p>
          <h1>服务目录</h1>
          <p>统一查看服务归属、运行环境、健康度和近期变更。</p>
        </header>
      </main>
    </AppShell>
  );
}
