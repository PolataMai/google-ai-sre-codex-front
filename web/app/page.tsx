import type { Metadata } from "next";
import { ChangeManagementPage } from "./ChangeManagementPage";

export const metadata: Metadata = {
  title: "变更中心 · OpsPilot",
  description: "统一查询发布、配置和数据库变更，快速还原每一次生产变化。",
};

export default function Home() {
  return <ChangeManagementPage />;
}
