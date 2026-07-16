import Link from "next/link";
import type { ReactNode } from "react";

export type NavPath = "/" | "/incidents" | "/changes" | "/services" | "/sources";

const PRIMARY_NAVIGATION: ReadonlyArray<{ href: NavPath; label: string }> = [
  { href: "/", label: "概览" },
  { href: "/incidents", label: "事故调查" },
  { href: "/changes", label: "变更中心" },
  { href: "/services", label: "服务目录" },
  { href: "/sources", label: "数据源" },
];

interface AppShellProps {
  activePath: NavPath;
  children: ReactNode;
}

export function AppShell({ activePath, children }: AppShellProps) {
  return (
    <div className="change-shell">
      <aside className="sidebar">
        <Link className="sidebar__brand" href="/" aria-label="OpsPilot 概览">
          <span aria-hidden="true">OP</span>
          <strong>OpsPilot</strong>
        </Link>
        <nav aria-label="主导航">
          <ul>
            {PRIMARY_NAVIGATION.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={activePath === item.href ? "page" : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar__account">
          <span className="sidebar__avatar" aria-hidden="true">林</span>
          <span>林致远 · SRE</span>
          <span>系统连接正常</span>
        </div>
      </aside>

      {children}
    </div>
  );
}
