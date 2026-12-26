import { apiJson, apiOptions, paginationMeta, parsePagination, publicMoment, publicPost } from "@/lib/api";
import { countApprovedCommentsBulk, getContentMetricsBulk, searchMoments, searchPosts } from "@/lib/db";
import { stripMarkdown } from "@/lib/markdown";
import { searchScope, type SearchSuggestion } from "@/lib/public-search";
import { getClientIp, hashIp } from "@/lib/request";
import { createSlidingWindowLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 进程内限流是反向代理限流的补充。短词由数据库先匹配再限制返回行数。
const allowSearchRequest = createSlidingWindowLimiter({ windowMs: 60_000, maxRequests: 60, maxKeys: 5_000 });

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  if (!query) return apiJson({ data: [], meta: paginationMeta(1, 20, 0), query: "" });
  if (!allowSearchRequest(hashIp(getClientIp(request)))) {
    return apiJson({ error: "搜索过于频繁，请稍后再试" }, 429);
  }

  // 全文搜索走 FTS5 索引（trigram 子串匹配）。与旧版内存过滤相比，搜索词现在也会
  // 匹配文章分类（postMatchesSearch 语义），属于小幅行为增强。
  const type = searchScope(params.get("type"));
  const posts = type === "moment" ? [] : searchPosts(query);
  const moments = type === "post" ? [] : searchMoments(query);
  // 联想列表只需要标题和定位信息，不读取评论、互动数据，也不传输正文和附件。
  if (params.get("view") === "suggestions") {
    const limit = 8;
    const candidates = [
      ...posts.slice(0, limit).map(post => ({ type: "post" as const, entry: post })),
      ...moments.slice(0, limit).map(moment => ({ type: "moment" as const, entry: moment })),
    ].sort((a, b) => Date.parse(b.entry.created_at) - Date.parse(a.entry.created_at));
    const data: SearchSuggestion[] = candidates.slice(0, limit).map(result => {
      const common = { id: result.entry.id, date: result.entry.created_at.slice(0, 10) };
      return result.type === "post"
        ? { ...common, type: "post", title: result.entry.title, slug: result.entry.slug }
        : { ...common, type: "moment", title: stripMarkdown(result.entry.content, 90) || "查看絮语" };
    });
    return apiJson({ data, meta: paginationMeta(1, limit, posts.length + moments.length), query });
  }
  const postIds = posts.map((post) => post.id);
  const momentIds = moments.map((moment) => moment.id);
  const postCommentCounts = countApprovedCommentsBulk("post", postIds);
  const momentCommentCounts = countApprovedCommentsBulk("moment", momentIds);
  const postMetrics = getContentMetricsBulk("post", postIds);
  const momentMetrics = getContentMetricsBulk("moment", momentIds);
  const emptyMetrics = { views: 0, likes: 0 };
  const results = [
    ...posts.map((post) => ({
      type: "post" as const,
      created_at: post.created_at,
      item: { ...publicPost(post, undefined, postCommentCounts.get(post.id) ?? 0), metrics: postMetrics.get(post.id) ?? emptyMetrics },
    })),
    ...moments.map((moment) => ({
      type: "moment" as const,
      created_at: moment.created_at,
      item: publicMoment(moment, momentCommentCounts.get(moment.id) ?? 0, undefined, momentMetrics.get(moment.id) ?? emptyMetrics),
    })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const { page, limit } = parsePagination(params);
  const start = (page - 1) * limit;
  return apiJson({ data: results.slice(start, start + limit), meta: paginationMeta(page, limit, results.length), query });
}

export function OPTIONS() {
  return apiOptions();
}
