import { countGithubRepositories, listGithubRepositories } from "@/lib/db";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import LifeAdminTabs from "@/components/admin/LifeAdminTabs";
import Link from "next/link";
import GithubAdminPanel from "@/components/admin/GithubAdminPanel";

export const dynamic = "force-dynamic";

export default async function AdminGithubPage({ searchParams }: { searchParams: Promise<{ url?: string; page?: string }> }) {
  const { url = "", page: rawPage } = await searchParams;
  const page = Math.min(10000, Math.max(1, parseInt(rawPage || "1", 10) || 1));
  const total = countGithubRepositories();
  const repositories = listGithubRepositories({ limit: 30, offset: (page - 1) * 30 });
  const pageUrl = (n: number) => `/admin/life/github?${new URLSearchParams({ page: String(n), ...(url ? { url } : {}) })}`;
  return (
    <div className="admin-page flex flex-col gap-4">
      <LifeAdminTabs />
      <AdminPageHeader
        eyebrow="LIFE · GITHUB"
        title={`GitHub 仓库（${total}）`}
        description="登记你自己的 GitHub 仓库并同步公开元数据。自动同步字段与自定义展示字段互不覆盖，前台只读数据库快照。"
      />
      <GithubAdminPanel repositories={repositories} total={total} initialUrl={url.slice(0, 2048)} />
      <nav className="flex gap-4" aria-label="仓库分页">{page > 1 && <Link href={pageUrl(page - 1)}>上一页</Link>}<span>第 {page} 页</span>{page * 30 < total && <Link href={pageUrl(page + 1)}>下一页</Link>}</nav>
    </div>
  );
}
