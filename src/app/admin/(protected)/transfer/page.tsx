import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { requireAdmin } from "@/lib/auth";
import TransferPanel from "./TransferPanel";

export const dynamic = "force-dynamic";

export default async function TransferPage() {
  await requireAdmin();
  return (
    <div className="admin-page admin-library-tools flex flex-col gap-5">
      <AdminPageHeader title="导入与导出" description="迁移笔记、收藏、主题和阅读记录。" />
      <TransferPanel />
    </div>
  );
}
