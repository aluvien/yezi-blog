import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db, getArticleReferenceArchive, getReferenceLibraryItem } from "@/lib/db";
import { listTopics, topicIdsFor } from "@/lib/db/topics";
import { readingState } from "@/lib/admin/reading";
import { referenceReaderHtmlToMarkdown } from "@/lib/article-reference-archive";
import { renderMarkdown } from "@/lib/markdown";
import ReadingNotebook from "@/components/admin/ReadingNotebook";
import ReaderDetails from "./ReaderDetails";
import styles from "./Reader.module.css";

/** This component renders private archived content and authenticates independently. */
export default async function Reader({
  referenceId,
  annotationId,
  returnHref,
}: {
  referenceId: number;
  annotationId?: number;
  returnHref?: string;
}) {
  await requireAdmin();
  const reference = getReferenceLibraryItem(referenceId);
  if (!reference) return <p role="status">这条收藏已不存在。</p>;
  const archive = getArticleReferenceArchive(reference.canonical_url);
  const topics = listTopics().map(({ id, name }) => ({ id, name }));
  const attached = topicIdsFor("reference", referenceId);
  const posts = db
    .prepare(
      `
    SELECT DISTINCT p.id,p.title,p.status FROM posts p JOIN article_references a ON a.post_id=p.id
    WHERE a.canonical_url=? OR a.url=? ORDER BY p.updated_at DESC LIMIT 20
  `,
    )
    .all(reference.canonical_url, reference.url) as Array<{ id: number; title: string; status: string }>;
  return (
    <article className={styles.reader}>
      <header>
        <p className={styles.eyebrow}>阅读收藏 · {reference.visibility === "public" ? "公开推荐" : "仅自己"}</p>
        <h2>{reference.title || reference.url}</h2>
        <p>
          {reference.source_name}
          {reference.author && ` · ${reference.author}`}
        </p>
        <nav className={styles.actions} aria-label="收藏操作">
          <a href={reference.url} target="_blank" rel="noopener noreferrer">
            原文 ↗
          </a>
          <Link href={`/admin/posts/new?referenceId=${reference.id}`}>据此写作</Link>
          <Link href={returnHref?.startsWith("/admin/knowledge?") ? returnHref : "/admin/knowledge"}>返回知识库</Link>
        </nav>
      </header>
      <ReaderDetails
        reference={{
          id: reference.id,
          note: reference.note,
          category: reference.category,
          tags: reference.tags,
          recommendation: reference.recommendation,
          visibility: reference.visibility,
        }}
        topics={topics}
        attached={attached}
      />
      {!!posts.length && (
        <details className={styles.details}>
          <summary>引用此收藏的文章（{posts.length}）</summary>
          <ul>
            {posts.map((post) => (
              <li key={post.id}>
                <Link href={`/admin/posts/${post.id}/edit`}>{post.title || "无标题"}</Link>
                {post.status === "draft" && " · 草稿"}
              </li>
            ))}
          </ul>
        </details>
      )}
      {archive ? (
        <>
          {archive.summary && (
            <aside className={styles.summary}>
              <strong>摘要</strong>
              <p>{archive.summary}</p>
            </aside>
          )}
          <ReadingNotebook
            key={archive.content_hash}
            referenceId={reference.id}
            contentHash={archive.content_hash}
            initial={readingState(reference.id, archive.content_hash)}
            initialAnnotationId={annotationId}
            html={renderMarkdown(archive.reader_markdown || referenceReaderHtmlToMarkdown(archive.reader_html))}
          />
        </>
      ) : (
        <p>正文尚未缓存，可在上方编辑收藏并重试。原始链接已经保存。</p>
      )}
    </article>
  );
}
