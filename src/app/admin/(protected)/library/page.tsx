import Link from "next/link";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { listTopics, topicLabels } from "@/lib/db/topics";
import { queryKnowledge } from "@/lib/knowledge/queries";
import BatchList from "./BatchList";

export const dynamic = "force-dynamic";
export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 120) : "";
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(params.page)) || 1));
  const { items, hasMore, total } = queryKnowledge({ view: "all", q, page, limit: 20 });
  const href = (p: number) => `/admin/library?${new URLSearchParams({ q, page: String(p) })}`;
  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader
        title="全部资料"
        description="管理文章、收藏、笔记和其他资料。"
        actions={
          <Link className="admin-button admin-button-secondary px-3" href="/admin/knowledge">
            打开我的知识库
          </Link>
        }
      />
      <form action="/admin/library" className="admin-batch-actions">
        <input name="q" type="search" aria-label="搜索资料" placeholder="搜索资料" defaultValue={q} />
        <button className="admin-button admin-button-secondary">搜索</button>
      </form>
      <BatchList key={href(page)} labels={topicLabels} items={items} topics={listTopics()} />
      <nav aria-label="资料分页" className="admin-batch-actions">
        <span>
          共 {total} 条 · 第 {page} 页
        </span>
        {page > 1 && <Link href={href(page - 1)}>上一页</Link>}
        {hasMore && <Link href={href(page + 1)}>下一页</Link>}
      </nav>
    </div>
  );
}
