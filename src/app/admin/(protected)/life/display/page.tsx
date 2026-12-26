import { topicLabels } from "@/lib/db/topics";
import Link from "next/link";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { queryKnowledge, queryPublicLife } from "@/lib/knowledge/queries";
import BatchList from "../../library/BatchList";

export const dynamic = "force-dynamic";
export default async function LifeDisplay({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 120) : "";
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(params.page)) || 1));
  const { items, hasMore, total } = queryKnowledge({ view: "all", q, page, limit: 20 });
  const featured = queryPublicLife({ limit: 1 }).featured;
  const href = (p: number) => `/admin/life/display?${new URLSearchParams({ q, page: String(p) })}`;
  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader
        title="小记展示管理"
        description="随笔和絮语可手动收录，也会随公开主题展示。其他公开资料自动进入时间线。"
        actions={
          <Link className="admin-button admin-button-secondary px-3" href="/life">
            预览小记
          </Link>
        }
      />
      <h2 className="font-medium">当前精选</h2>
      <BatchList labels={topicLabels} items={featured} topics={[]} display />
      <form action="/admin/life/display" className="admin-batch-actions">
        <input name="q" type="search" aria-label="搜索资料" placeholder="搜索资料" defaultValue={q} />
        <button className="admin-button admin-button-secondary">搜索</button>
      </form>
      <h2 className="font-medium">全部资料</h2>
      <BatchList key={href(page)} labels={topicLabels} items={items} topics={[]} display />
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
