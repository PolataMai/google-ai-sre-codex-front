import { ChangeManagementPage } from "../ChangeManagementPage";
import { AppShell } from "../components/AppShell";
import { createPageMetadata } from "../page-metadata";

export const metadata = createPageMetadata(
  "变更中心 · OpsPilot",
  "统一查询发布、配置和数据库变更，快速还原每一次生产变化。",
);

export default function ChangesPage() {
  return (
    <AppShell activePath="/changes">
      <ChangeManagementPage />
    </AppShell>
  );
}
