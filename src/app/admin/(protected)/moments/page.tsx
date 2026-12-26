import Link from "next/link";
import { getContentMetricsBulk, lifeEventNodeMapByMoment, parseMomentImages, db, type Moment } from "@/lib/db";
import { deleteMomentAction } from "@/lib/actions/moments";
import { formatDate } from "@/lib/format";
import DeleteButton from "@/components/admin/DeleteButton";
import AdminPageHeader from "@/components/admin/AdminPageHeader";

export const dynamic = "force-dynamic";

export default async function AdminMomentsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const { page: rawPage, q: rawQuery } = await searchParams;
  const q = (rawQuery || "").trim().slice(0, 200);
  const term = `%${q.replace(/[!%_]/g, "!$&")}%`;
  const page = Math.min(10000, Math.max(1, Number.parseInt(rawPage || "1", 10) || 1));
  const total = (db.prepare("SELECT COUNT(*) AS count FROM moments WHERE content LIKE ? ESCAPE '!'").get(term) as { count: number }).count;
  const moments = db.prepare("SELECT * FROM moments WHERE content LIKE ? ESCAPE '!' ORDER BY created_at DESC, id DESC LIMIT 30 OFFSET ?").all(term, (page - 1) * 30) as Moment[];
  const pageUrl = (n: number) => `/admin/moments?${new URLSearchParams({ page: String(n), q })}`;
  const metrics = getContentMetricsBulk("moment", moments.map((moment) => moment.id));
  // 一次批量查出「源絮语 → 生活节点」映射，避免每行单独查询（N+1）。
  const nodeMap = lifeEventNodeMapByMoment();

  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader
        eyebrow="MOMENTS"
        title={`絮语（${total}）`}
        description="浏览数在访客实际看到絮语时统计，同一访客对同一条内容 30 天内只计一次；总浏览数也会汇总到仪表盘。"
        actions={(
          <Link
            href="/admin/moments/new"
            className="admin-button admin-button-primary rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white active:bg-neutral-700"
          >
            + 写絮语
          </Link>
        )}
      />
      <form className="flex gap-2"><input name="q" defaultValue={q} placeholder="搜索絮语" className="rounded-lg border px-3 py-2" /><button className="admin-button">搜索</button></form>
      {moments.length === 0 && <p className="admin-card admin-empty-state">还没有絮语</p>}
      <ul className="flex flex-col gap-2">
        {moments.map((moment) => {
          const images = parseMomentImages(moment);
          const nodeId = nodeMap.get(moment.id);
          return (
            <li key={moment.id} className="admin-card admin-content-card rounded-2xl bg-white p-4 shadow-sm sm:p-5">
              <Link
                href={`/admin/moments/${moment.id}/edit`}
                className="block whitespace-pre-wrap text-base transition-colors hover:text-accent"
                aria-label="编辑这条絮语"
              >
                {moment.content}
              </Link>
              {images.length > 0 && (
                <div className="mt-2 flex gap-2 overflow-x-auto">
                  {images.map((src, index) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img loading="lazy" key={`${src}-${index}`} src={src} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-neutral-200 object-cover" />
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-neutral-400">
                  {formatDate(moment.created_at)}
                  <span className="mx-2">·</span>
                  浏览 {metrics.get(moment.id)?.views ?? 0}
                  <span className="mx-2">·</span>
                  点赞 {metrics.get(moment.id)?.likes ?? 0}
                </span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Link href={`/moments#moment-${moment.id}`} target="_blank" className="admin-action-link admin-action-link-primary text-sm text-blue-700 hover:text-blue-900">查看</Link>
                  <Link href={`/admin/moments/${moment.id}/edit`} className="admin-action-link admin-action-link-primary text-sm text-neutral-700 hover:text-neutral-950">编辑</Link>
                  {nodeId
                    ? <Link href={`/admin/life/milestones/${nodeId}/edit`} className="admin-action-link text-sm text-emerald-700 hover:text-emerald-900">已提取节点</Link>
                    : <Link href={`/admin/life/milestones/extract/${moment.id}`} className="admin-action-link text-sm text-neutral-700 hover:text-neutral-950">提取节点</Link>}
                  <DeleteButton action={deleteMomentAction.bind(null, moment.id)} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <nav className="flex gap-4" aria-label="絮语分页">{page > 1 && <Link href={pageUrl(page - 1)}>上一页</Link>}<span>第 {page} 页</span>{page * 30 < total && <Link href={pageUrl(page + 1)}>下一页</Link>}</nav>
    </div>
  );
}
