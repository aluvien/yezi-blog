import { db, getPost, listArticleReferenceSnapshotsForPost, type Post } from "@/lib/db";
import {
  decodeSiteArticleReferencePayload,
  normalizeArticleReferenceSnapshot,
  type ArticleReferenceSnapshot,
} from "@/lib/article-reference";

export type LinkedPost = Pick<Post, "id" | "title" | "slug" | "status">;

/** 已发表的快照可继续使用。收藏的私人备注、归档与批注不会进入快照。 */
export function privateReferencesForPublication(snapshots: ArticleReferenceSnapshot[], postId?: number) {
  const existing = postId && getPost(postId)?.status === "published" ? listArticleReferenceSnapshotsForPost(postId) : [];
  const lookup = db.prepare(`
    SELECT 1 FROM reference_library WHERE visibility = 'private'
      AND (canonical_url IN (?, ?) OR url IN (?, ?)) LIMIT 1
  `);
  const privateTitles = new Set<string>();
  for (const item of snapshots) {
    const snapshot = normalizeArticleReferenceSnapshot(item);
    const { canonicalUrl, url } = snapshot;
    if (!lookup.get(canonicalUrl, url, canonicalUrl, url)) continue;
    if (existing.some((old) => old.canonicalUrl === canonicalUrl && old.url === url)) continue;
    privateTitles.add(snapshot.title || url);
  }
  return [...privateTitles];
}

export function linkedSlugs(content: string): Set<string> {
  const links = new Set<string>();
  for (const match of content.matchAll(/!site-reference(?::|[ \t]+)([A-Za-z0-9_-]+)/g)) {
    const link = decodeSiteArticleReferencePayload(match[1]);
    if (link) links.add(link.slug);
  }
  for (const match of content.matchAll(/\]\(\s*<?\/posts\/([^\s?#)>]+)/g)) {
    try {
      links.add(decodeURIComponent(match[1]));
    } catch {
      /* 忽略无法解码的链接。 */
    }
  }
  return links;
}

/** 仅在打开编辑页时查找反向引用。输入正文时只查询当前已引用的文章。 */
export function incomingPostLinks(post: Pick<Post, "id" | "slug">) {
  const candidates = db
    .prepare(
      `
    SELECT id, title, slug, status, content FROM posts
    WHERE id != ? AND (instr(content, '!site-reference') > 0 OR instr(content, '/posts/') > 0)
    ORDER BY updated_at DESC, id DESC
  `,
    )
    .iterate(post.id) as Iterable<LinkedPost & { content: string }>;
  const incoming: LinkedPost[] = [];
  for (const { content, ...source } of candidates) {
    if (linkedSlugs(content).has(post.slug)) incoming.push(source);
  }
  return incoming;
}

export function outgoingPostLinks(postId: number | undefined, content: string) {
  const slugs = [...linkedSlugs(content)];
  if (slugs.length === 0) return [];
  return db
    .prepare(
      `
    SELECT id, title, slug, status FROM posts
    WHERE id != ? AND slug IN (SELECT value FROM json_each(?))
    ORDER BY updated_at DESC, id DESC
  `,
    )
    .all(postId ?? 0, JSON.stringify(slugs)) as LinkedPost[];
}
