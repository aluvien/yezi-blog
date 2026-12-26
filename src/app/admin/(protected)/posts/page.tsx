import Link from "next/link";
import { ChevronLeft, ChevronRight, Ellipsis, Plus, Search } from "lucide-react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import DeleteButton from "@/components/admin/DeleteButton";
import { listNewDrafts } from "@/lib/admin/editor-history";
import { deletePostAction } from "@/lib/actions/posts";
import { countAllPosts, getContentMetricsBulk, listAllPosts, type AdminPostStatus } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { parsePostTags } from "@/lib/post-tags";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const filters = [
  { status: "all", label: "全部" },
  { status: "draft", label: "草稿" },
  { status: "published", label: "已发布" },
] as const;

function postsHref(status: AdminPostStatus, search: string, page = 1) {
  const query = new URLSearchParams();
  if (status !== "all") query.set("status", status);
  if (search) query.set("search", search);
  if (page > 1) query.set("page", String(page));
  return query.size ? `/admin/posts?${query}` : "/admin/posts";
}

export default async function AdminPostsPage({ searchParams }: {
  searchParams: Promise<{ status?: string | string[]; search?: string | string[]; page?: string | string[] }>;
}) {
  const params = await searchParams;
  const status = params.status === "draft" || params.status === "published" ? params.status : "all";
  const search = typeof params.search === "string" ? params.search.trim().slice(0, 120) : "";
  const total = countAllPosts({ status, search });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requestedPage = typeof params.page === "string" ? Number(params.page) : 1;
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
  const posts = listAllPosts({ status, search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const newDrafts = status !== "published" && !search && page === 1 ? listNewDrafts() : [];
  const metrics = getContentMetricsBulk("post", posts.map(post => post.id));

  return (
    <div className="admin-page admin-posts flex flex-col">
      <AdminPageHeader title="文章" actions={
        <Link href="/admin/posts/new" className="admin-button admin-button-primary"><Plus aria-hidden="true" size={16} />写文章</Link>
      } />
      {newDrafts.length > 0 && (
        <details className="admin-card mb-4 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">待继续写作的服务器草稿（{newDrafts.length}）</summary>
          <ul className="mt-2 space-y-2">
            {newDrafts.map(draft => <li key={draft.id}>
              <Link className="flex items-center justify-between gap-3 text-sm" href={draft.origin?.startsWith("note:") ? "/admin/posts/new?note="+draft.origin.slice(5)
                : draft.origin?.startsWith("excerpt:") ? "/admin/posts/new?referenceId="+draft.origin.split(":")[1]+"&excerpt="+draft.origin.split(":")[2] : draft.referenceId
                ? `/admin/posts/new?referenceId=${draft.referenceId}` : "/admin/posts/new"}>
                <span className="truncate">{draft.title || "未命名草稿"}</span>
                <time className="shrink-0 text-xs text-neutral-500" dateTime={draft.savedAt}>{formatDate(draft.savedAt)}</time>
              </Link>
            </li>)}
          </ul>
        </details>
      )}
      <section className="admin-card" aria-label="文章列表">
        <div className="admin-post-toolbar">
          <nav className="admin-post-filters" aria-label="筛选文章">
            {filters.map(filter => (
              <Link key={filter.status} href={postsHref(filter.status, search)} aria-current={status === filter.status ? "true" : undefined} prefetch={false}>{filter.label}</Link>
            ))}
          </nav>
          <form action="/admin/posts" method="get" className="admin-post-search" role="search" key={status}>
            {status !== "all" && <input type="hidden" name="status" value={status} />}
            <input type="search" aria-label="搜索文章" name="search" placeholder="搜索文章" maxLength={120} defaultValue={search} key={search} />
            <button type="submit" className="admin-button admin-button-secondary" aria-label="提交搜索"><Search size={17} aria-hidden="true" /></button>
          </form>
        </div>
        {posts.length ? (
          <ul className="admin-post-list">
            {posts.map(post => {
              const tags = parsePostTags(post.tags);
              const { views, likes } = metrics.get(post.id) ?? { views: 0, likes: 0 };
              const editHref = `/admin/posts/${post.id}/edit`;
              return (
                <li key={post.id} className="admin-post-row">
                  <div className="admin-post-title">
                    <Link href={editHref} aria-label={`编辑文章：${post.title}`}>{post.title}</Link>
                    <div className="admin-post-meta">
                      <span>/{post.slug}</span>
                      {post.category.trim() && <span>{post.category}</span>}
                      {tags.map(tag => <span key={tag}>#{tag}</span>)}
                    </div>
                  </div>
                  <span className={`admin-status-tag${post.status === "published" ? " is-good" : ""}`}>{post.status === "published" ? "已发布" : "草稿"}</span>
                  <div className="admin-post-meta admin-post-timing">
                    <time dateTime={post.updated_at}>{formatDate(post.updated_at)}</time>
                    <span>浏览 {views} · 点赞 {likes}</span>
                  </div>
                  <details name="admin-post-actions" className="admin-file-menu admin-post-menu">
                    <summary aria-label={`更多操作：${post.title}`}><Ellipsis size={18} aria-hidden="true" /></summary>
                    <div className="admin-file-popover">
                      {post.status === "published" && <Link href={`/posts/${encodeURIComponent(post.slug)}`} target="_blank" rel="noopener noreferrer">查看文章</Link>}
                      <DeleteButton action={deletePostAction.bind(null, post.id)} />
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        ) : <p className="admin-dashboard-empty">{status === "all" && !search ? "还没有文章" : "没有符合条件的文章"}</p>}
        <div className="admin-post-pagination">
          <span>共 {total} 篇</span>
          {pageCount > 1 && (
            <nav aria-label="文章分页">
              {page > 1 && <Link href={postsHref(status, search, page - 1)} aria-label="上一页" prefetch={false}><ChevronLeft size={16} aria-hidden="true" /></Link>}
              <span>{page} / {pageCount}</span>
              {page < pageCount && <Link href={postsHref(status, search, page + 1)} aria-label="下一页" prefetch={false}><ChevronRight size={16} aria-hidden="true" /></Link>}
            </nav>
          )}
        </div>
      </section>
    </div>
  );
}
