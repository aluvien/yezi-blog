import Link from "next/link";
import { listCommentsForAdmin, countCommentsForAdmin } from "@/lib/db";
import { formatDate } from "@/lib/format";
import CommentActions from "@/components/admin/CommentActions";
import AdminPageHeader from "@/components/admin/AdminPageHeader";

export const dynamic = "force-dynamic";

type Filter = "all" | "pending" | "approved";

export default async function AdminCommentsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const { status: rawStatus, page: rawPage } = await searchParams;
  const page = Math.min(10000, Math.max(1, Number.parseInt(rawPage || "1", 10) || 1));
  const status: Filter = rawStatus === "pending" || rawStatus === "approved" ? rawStatus : "all";
  const comments = listCommentsForAdmin({ status, limit: 30, offset: (page - 1) * 30 });
  const pendingCount = countCommentsForAdmin("pending");
  const approvedCount = countCommentsForAdmin("approved");
  const total = countCommentsForAdmin(status);
  const tabs: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "全部", count: pendingCount + approvedCount },
    { value: "pending", label: "待审核", count: pendingCount },
    { value: "approved", label: "已公开", count: approvedCount },
  ];

  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader eyebrow="COMMENTS" title="评论管理" description="审核访客评论、公开或撤回，并以作者身份回复。" />
      <nav className="admin-tabs admin-tabs-list" aria-label="评论筛选">
        {tabs.map((tab) => (
          <Link
            key={tab.value}
            href={tab.value === "all" ? "/admin/comments" : `/admin/comments?status=${tab.value}`}
            className="admin-tab"
            aria-current={status === tab.value ? "page" : undefined}
          >
            {tab.label} {tab.count}
          </Link>
        ))}
      </nav>
      {comments.length === 0 && <p className="admin-card admin-empty-state">当前筛选下暂无评论</p>}
      <ul className="flex flex-col gap-3">
        {comments.map((comment) => {
          const targetHref = comment.target_type === "post"
            ? comment.target_slug ? `/posts/${comment.target_slug}#comments` : null
            : `/moments#moment-${comment.target_id}`;
          return (
            <li key={comment.id} className="admin-card admin-content-card rounded-2xl bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 max-w-full text-sm font-medium">
                  {comment.nickname}
                  <span className="ml-2 break-all text-xs font-normal text-neutral-400">{comment.email || "未留邮箱"}</span>
                  <span className={`ml-2 inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs ${comment.status === "pending" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`}>
                    {comment.status === "pending" ? "待审核" : "已公开"}
                  </span>
                  {comment.website && (
                    <a href={comment.website} target="_blank" rel="noopener noreferrer" className="admin-action-link admin-action-link-primary ml-2 break-all text-xs font-normal text-blue-700">网站</a>
                  )}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-base leading-7">{comment.content}</p>
              {comment.admin_reply && (
                <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm leading-6 text-green-900">
                  <span className="font-medium">作者回复：</span>{comment.admin_reply}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-500">
                <span>{comment.target_type === "post" ? "文章" : "絮语"}：</span>
                {targetHref ? <Link href={targetHref} target="_blank" className="admin-link max-w-full truncate text-blue-700 hover:text-blue-900">{comment.target_label ?? "查看内容"}</Link> : <span>{comment.target_label ?? "目标已删除"}</span>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-400">
                <span>IP 摘要 {comment.ip_address || "历史记录无摘要"}</span><span>·</span><span>{formatDate(comment.created_at)}</span>
              </div>
              <CommentActions id={comment.id} status={comment.status} initialReply={comment.admin_reply} />
            </li>
          );
        })}
      </ul>
      <nav className="flex gap-4" aria-label="评论分页">{page > 1 && <Link href={`/admin/comments?status=${status}&page=${page - 1}`}>上一页</Link>}<span>第 {page} 页</span>{page * 30 < total && <Link href={`/admin/comments?status=${status}&page=${page + 1}`}>下一页</Link>}</nav>
    </div>
  );
}
