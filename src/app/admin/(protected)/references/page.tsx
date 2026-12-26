import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen, FilePenLine, Search } from "lucide-react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import AdminReferenceAddButton from "@/components/admin/AdminReferenceAddButton";
import ReferenceDetail from "@/components/admin/ReferenceDetail";
import {
  PendingReferenceRefresh, ReferenceRowActions, ReferenceSelectionCheckbox, ReferenceSelectionProvider,
} from "@/components/admin/ReferenceSelectionControls";
import { listCategories } from "@/lib/db";
import {
  countReferenceLibrary, listReferenceLibrary, listReferenceLibraryCategories, listReferenceLibrarySources, listReferenceLibraryTags,
} from "@/lib/db/references";
import { listTopics } from "@/lib/db/topics";
import { referencePageInfo, referenceEditDefaults } from "@/lib/admin/reference-management";
import { referenceFilters, referenceHref, type SearchParameters } from "@/lib/admin/reference-filters";
import { formatDateOnly } from "@/lib/format";
import styles from "@/components/admin/ReferenceLibrary.module.css";

export const dynamic = "force-dynamic";
const pageSize = 20;
const statuses = { inbox: "待读", read: "已读", archived: "已归档" };
const quickFilters = [
  ["全部", "", ""], ["待读", "status", "inbox"], ["已读", "status", "read"],
  ["星标", "favorite", "1"], ["未整理", "unorganized", "1"], ["已归档", "status", "archived"],
];

function ReferenceFilters({ filters, topics, categories, tags }: {
  filters: URLSearchParams;
  topics: ReturnType<typeof listTopics>;
  categories: string[];
  tags: string[];
}) {
  const sources = listReferenceLibrarySources();
  const base = new URLSearchParams(filters);
  for (const name of ["status", "favorite", "unorganized", "archiveFailed"]) base.delete(name);
  const selected = filters.get("status") || filters.get("favorite") || filters.get("unorganized") || filters.get("archiveFailed");
  return (
    <div className={styles.filters}>
      <nav aria-label="收藏状态">
        {quickFilters.map(([label, name, value]) => (
          <Link
            key={label}
            href={name ? referenceHref(base, { [name]: value }) : referenceHref(base)}
            aria-current={(name ? filters.get(name) === value : !selected) ? "page" : undefined}
            scroll={false}
          >{label}</Link>
        ))}
        {filters.has("archiveFailed") && <Link href={referenceHref(filters)} aria-current="page">解析或缓存失败</Link>}
      </nav>
      <form action="/admin/references" method="get" key={filters.toString()}>
        {["status", "favorite", "unorganized", "archiveFailed"].map(name => filters.has(name) && (
          <input key={name} type="hidden" name={name} value={filters.get(name)!} />
        ))}
        <input type="search" name="q" aria-label="搜索收藏" maxLength={120} placeholder="搜索标题、作者、来源、备注或正文" defaultValue={filters.get("q") ?? ""} />
        <details className="admin-advanced-filters"><summary>更多筛选</summary>
        <div className="admin-advanced-filters-fields">
        <select aria-label="主题" name="topic" defaultValue={filters.get("topic") ?? ""}>
          <option value="">全部主题</option>
          {topics.map(topic => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
        </select>
        <select aria-label="来源" name="source" defaultValue={filters.get("source") ?? ""}>
          <option value="">全部来源</option>
          {sources.map(({ source }) => <option key={source} value={source}>{source}</option>)}
        </select>
        <select aria-label="可见性" name="visibility" defaultValue={filters.get("visibility") ?? ""}>
          <option value="">全部可见性</option>
          <option value="private">私密</option>
          <option value="public">公开</option>
        </select>
        <select aria-label="收藏时间" name="period" defaultValue={filters.get("period") ?? ""}>
          <option value="">全部时间</option>
          <option value="7">近 7 天</option>
          <option value="30">近 30 天</option>
          <option value="365">近一年</option>
        </select>
        <select aria-label="分类" name="category" defaultValue={filters.get("category") ?? ""}>
          <option value="">全部分类</option>
          <option value="__uncategorized">未分类</option>
          {categories.map(category => <option key={category} value={category}>{category}</option>)}
        </select>
        <select aria-label="标签" name="tag" defaultValue={filters.get("tag") ?? ""}>
          <option value="">全部标签</option>
          {tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
        </select>
        </div></details>
        <button type="submit" className="admin-button admin-button-secondary"><Search size={15} aria-hidden="true" />筛选</button>
        {filters.size > 0 && <Link href="/admin/references">清除筛选</Link>}
      </form>
    </div>
  );
}

export default async function AdminReferencesPage({ searchParams }: { searchParams: Promise<SearchParameters> }) {
  const { query, filters, id, page: requestedPage } = referenceFilters(await searchParams);
  const total = countReferenceLibrary(query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pages);
  const references = listReferenceLibrary({ ...query, limit: pageSize, offset: (page - 1) * pageSize });
  const details = id ? referenceEditDefaults(id) : null;
  const categories = [...new Set([
    ...listCategories().map(item => item.name),
    ...listReferenceLibraryCategories().map(item => item.category),
  ])].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const tags = listReferenceLibraryTags().map(item => item.tag);
  const topics = listTopics();
  const archives = referencePageInfo(references.map(item => item.id));
  const pending = references.filter(item => item.parse_status === "pending" || ["queued", "running"].includes(archives.get(item.id)?.state ?? "")).map(item => item.id);
  if (details && !pending.includes(details.item.id) && (details.item.parse_status === "pending" || details.archive?.state === "running" || details.archive?.state === "queued")) {
    pending.push(details.item.id);
  }
  const returnHref = referenceHref(filters, { page: page > 1 ? page : undefined });

  return (
    <div className={`admin-page admin-library-tools flex flex-col ${styles.library}`}>
      <AdminPageHeader title="收藏文章" actions={<Link href="/admin/topics" className="admin-button admin-button-secondary">管理主题</Link>} />
      <AdminReferenceAddButton />
      <ReferenceFilters filters={filters} topics={topics} categories={categories} tags={tags} />
      <PendingReferenceRefresh ids={pending} />
      {id && !details && <p role="status">这条收藏已移除或不存在。 <Link href={returnHref}>返回列表</Link></p>}
      {references.length ? (
        <div className="admin-card">
          <ReferenceSelectionProvider ids={references.map(item => item.id)} topics={topics} categories={categories} key={returnHref}>
            <ul aria-label="收藏列表" className={styles.list}>
              {references.map(item => {
                const topicNames = archives.get(item.id)?.topics ?? [];
                const archive = archives.get(item.id);
                return (
                  <li key={item.id}>
                    <ReferenceSelectionCheckbox id={item.id} title={item.title} />
                    <Link href={referenceHref(filters, { page: page > 1 ? page : undefined, id: item.id })} scroll={false} className={styles.rowTitle}>
                      <strong>{item.title}</strong>
                      <span>{[item.source_name, item.author, item.category, ...topicNames].filter(Boolean).join(" · ")}</span>
                      {item.parse_status !== "ready" ? <small>{item.parse_status === "pending" ? "正在解析" : "解析失败，点击重试"}</small>
                        : archive?.state === "failed" ? <small>缓存失败，点击重试</small>
                        : (archive?.state === "queued" || archive?.state === "running") ? <small>正在缓存正文</small> : null}
                    </Link>
                    <div className={styles.rowMetadata}>
                      <span>{statuses[item.status]} · {item.visibility === "public" ? "公开" : "私密"}</span>
                      <time dateTime={item.saved_at || item.created_at}>{formatDateOnly(item.saved_at || item.created_at)}</time>
                    </div>
                    <div className={styles.rowLinks}>
                      {item.archive_captured_at && <Link href={`/admin/references/${item.id}/reader`} title="阅读缓存" aria-label="阅读缓存"><BookOpen size={17} aria-hidden="true" /></Link>}
                      <Link href={`/admin/posts/new?referenceId=${item.id}`} title="据此写作" aria-label="据此写作"><FilePenLine size={17} aria-hidden="true" /></Link>
                    </div>
                    <ReferenceRowActions id={item.id} status={item.status} favorite={item.favorite} />
                  </li>
                );
              })}
            </ul>
          </ReferenceSelectionProvider>
          <nav className={styles.pagination} aria-label="收藏分页">
            <span>共 {total} 条 · 第 {page} / {pages} 页</span>
            {page > 1 && <Link href={referenceHref(filters, { page: page - 1 })}><ArrowLeft size={15} aria-hidden="true" />上一页</Link>}
            {page < pages && <Link href={referenceHref(filters, { page: page + 1 })}>下一页<ArrowRight size={15} aria-hidden="true" /></Link>}
          </nav>
        </div>
      ) : (
        <p className="admin-card admin-empty-state">{filters.size ? "没有匹配的收藏" : "粘贴链接，保存第一篇文章"}</p>
      )}
      {details && <ReferenceDetail key={details.item.id} details={details} returnHref={returnHref} topics={topics} categories={categories} tagOptions={tags} />}
    </div>
  );
}
