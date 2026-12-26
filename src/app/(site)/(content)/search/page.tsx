import { getCachedSiteSettings } from "@/lib/server-data";
import Form from "next/form";
import type { Metadata } from "next";
import { countApprovedCommentsBulk, getContentMetricsBulk, searchMoments, searchPosts } from "@/lib/db";
import { getSiteAuthor } from "@/lib/site";
import { getAuthorAvatar } from "@/lib/author";
import { PostEntry } from "@/components/site/PostEntry";
import { MomentEntry } from "@/components/site/MomentEntry";
import { PageHeader } from "@/components/site/PageHeader";
import { getSession } from "@/lib/auth";
import { SEARCH_SCOPES, searchScope } from "@/lib/public-search";
import styles from "./search.module.css";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "搜索",
  robots: { index: false, follow: true },
  description: "搜索文章与絮语。",
  alternates: { canonical: PUBLIC_ROUTES.search },
};

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; type?: string | string[] }> }) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const scope = searchScope(params.type);
  const form = (
    <Form key={JSON.stringify([query, scope])} action={PUBLIC_ROUTES.search} role="search" className={styles.form}>
      <input name="q" type="search" aria-label="站内搜索" placeholder="搜索随笔和絮语" defaultValue={query} maxLength={100} required />
      <select name="type" aria-label="搜索范围" defaultValue={scope}>
        {SEARCH_SCOPES.map(item => <option value={item.value} key={item.value}>{item.label}</option>)}
      </select>
      <button type="submit">搜索</button>
    </Form>
  );
  if (!query) {
    return (
      <div className="mx-auto max-w-[760px] py-8 md:py-12">
        <PageHeader eyebrow="站内搜索" title="搜索" description="输入关键词，查找文章与絮语。" />
        {form}
      </div>
    );
  }
  // 全文搜索走 FTS5 索引（trigram 子串匹配，行为与内存过滤一致）。
  const posts = scope === "moment" ? [] : searchPosts(query);
  const moments = scope === "post" ? [] : searchMoments(query);
  const siteSettings = getCachedSiteSettings();
  const authorName = getSiteAuthor(siteSettings);
  const isAuthorized = !!(await getSession());
  const postCommentCounts = countApprovedCommentsBulk("post", posts.map((post) => post.id));
  const momentCommentCounts = countApprovedCommentsBulk("moment", moments.map((moment) => moment.id));
  const momentMetrics = getContentMetricsBulk("moment", moments.map((moment) => moment.id));
  const emptyMetrics = { views: 0, likes: 0 };
  const results = [
    ...posts.map((post) => ({ type: "post" as const, createdAt: post.created_at, post })),
    ...moments.map((moment) => ({ type: "moment" as const, createdAt: moment.created_at, moment })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return (
    <div className="mx-auto max-w-[760px] py-8 md:py-12">
      <PageHeader
        eyebrow="站内搜索"
        title={`搜索：${query}`}
        description={`找到 ${posts.length + moments.length} 条相关记录。`}
      />

      {form}
      {results.length === 0 ? (
        <p className="py-16 text-center text-[14px] text-muted">没有找到相关内容。</p>
      ) : (
        <div>
          {results.map((result) => result.type === "post" ? (
            <div key={`post-${result.post.id}`} className="py-6 md:py-7">
              <PostEntry post={result.post} commentCount={postCommentCounts.get(result.post.id) ?? 0} canEdit={isAuthorized} />
            </div>
          ) : (
            <div key={`moment-${result.moment.id}`} className="py-6 md:py-7">
              <MomentEntry
                moment={result.moment}
                commentCount={momentCommentCounts.get(result.moment.id) ?? 0}
                metrics={momentMetrics.get(result.moment.id) ?? emptyMetrics}
                authorName={authorName}
                authorAvatar={getAuthorAvatar(siteSettings) || undefined}
                authorAvatarNoBorder={siteSettings.author_avatar_no_border === "1"}
                canEdit={isAuthorized}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
