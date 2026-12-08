import { redirect } from "next/navigation";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import FirstRunSetup from "@/components/admin/FirstRunSetup";
import { hasPendingFirstRunSetup } from "@/lib/first-run-setup";
import { site } from "@/lib/site";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (!hasPendingFirstRunSetup()) redirect("/admin");
  return (
    <div className="admin-page flex flex-col">
      <AdminPageHeader title="设置叶子博客" description="创建一个新站点，或从已有的博客备份继续。" />
      <FirstRunSetup defaultName={site.name} />
    </div>
  );
}
