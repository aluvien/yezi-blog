import Link from "next/link";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import OrganizePanel from "@/components/admin/OrganizePanel";
import { listTopics } from "@/lib/db/topics";
import { db } from "@/lib/db/core";
export const dynamic = "force-dynamic";
export default async function OrganizePage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(10000, parseInt(params.page || "1", 10) || 1));
  const q = (params.q || "").trim().slice(0, 120);
  const rows = db
    .prepare(
      "SELECT id, title, summary FROM reference_library WHERE instr(lower(title || ' ' || summary), lower(?)) > 0 ORDER BY updated_at DESC, id DESC LIMIT 31 OFFSET ?",
    )
    .all(q, (page - 1) * 30) as { id: number; title: string; summary: string }[];
  const link = (n: number) => `/admin/organize?${new URLSearchParams({ page: String(n), q })}`;
  return (
    <div className="admin-page admin-library-tools flex flex-col gap-4">
      <AdminPageHeader
        eyebrow="ORGANIZE"
        title="辅助整理"
        description="选择当前页收藏，查看本地相似条目，或主动请求 AI 提供整理建议。"
      />
      <form className="flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={q}
          placeholder="搜索标题或摘要"
          aria-label="按标题或摘要查找"
          className="min-w-0 flex-1 rounded-lg border px-3 py-2"
        />
        <button className="admin-button admin-button-secondary">搜索</button>
      </form>
      <OrganizePanel
        key={`${page}:${q}`}
        items={rows.slice(0, 30)}
        topics={listTopics().map(({ id, name }) => ({ id, name }))}
      />
      <nav className="flex gap-4">
        {page > 1 && <Link href={link(page - 1)}>上一页</Link>}
        <span>第 {page} 页</span>
        {rows.length > 30 && <Link href={link(page + 1)}>下一页</Link>}
      </nav>
    </div>
  );
}
