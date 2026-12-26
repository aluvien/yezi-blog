import { db, getPostAttachments, listArticleReferenceSnapshotsForPost, type Post } from "@/lib/db";
import { now } from "@/lib/db/core";
import { isPostEditorDraft, type PostEditorDraft } from "@/lib/editor-draft";
import { parsePostTags } from "@/lib/post-tags";

export type Revision = { id: number; savedAt: string; committed: boolean; title: string };
export type EditorScope = { postId?: number; referenceId?: number; origin?: string };

export function editorKey({ postId, referenceId, origin }: EditorScope): string {
  if (postId) return `post:${postId}`;
  if (origin && /^(note:[a-f0-9-]{36}|excerpt:\d+:\d+)$/.test(origin)) return `post:new:${origin}`;
  return referenceId ? `post:new:${referenceId}` : "post:new";
}

export function postDraft(post: Post): PostEditorDraft {
  return {
    title: post.title,
    slug: post.slug,
    category: post.category,
    tags: parsePostTags(post.tags).join(", "),
    content: post.content,
    cover: post.cover,
    status: post.status,
    attachments: getPostAttachments(post.id),
    referenceSnapshots: listArticleReferenceSnapshotsForPost(post.id),
    seoDescription: post.seo_description,
    seoNoindex: post.seo_noindex === 1,
  };
}

export function listRevisions(scope: EditorScope): Revision[] {
  const rows = db
    .prepare(
      `
    SELECT id, saved_at AS savedAt, committed, title
    FROM editor_revisions WHERE draft_key = ? ORDER BY id DESC LIMIT 20
  `,
    )
    .all(editorKey(scope)) as Array<Omit<Revision, "committed"> & { committed: number }>;
  return rows.map((row) => ({ ...row, committed: Boolean(row.committed) }));
}

/** 只列出尚未创建正式文章的草稿，按独立写作入口归组。 */
export function listNewDrafts() {
  return db
    .prepare(
      `
    WITH recent AS (
      SELECT max(id) AS id FROM editor_revisions
      WHERE draft_key >= 'post:new' AND draft_key < 'post:new;'
      GROUP BY draft_key
    )
    SELECT r.id, r.saved_at AS savedAt, r.title, source.id AS referenceId, substr(r.draft_key,10) AS origin
    FROM recent JOIN editor_revisions r ON r.id = recent.id
    LEFT JOIN reference_library source ON source.id = CAST(substr(r.draft_key, 10) AS INTEGER)
    WHERE r.post_id IS NULL AND (r.draft_key = 'post:new' OR source.id IS NOT NULL OR r.draft_key LIKE 'post:new:note:%' OR r.draft_key LIKE 'post:new:excerpt:%')
    ORDER BY r.id DESC LIMIT 20
  `,
    )
    .all() as Array<{ id: number; savedAt: string; title: string; referenceId: number | null; origin:string }>;
}

export function readRevision(scope: EditorScope, id: number): PostEditorDraft | null {
  const row = db
    .prepare("SELECT payload FROM editor_revisions WHERE draft_key = ? AND id = ?")
    .get(editorKey(scope), id) as { payload: string } | undefined;
  if (!row) return null;
  const value: unknown = JSON.parse(row.payload);
  return isPostEditorDraft(value) ? value : null;
}

function appendRevision(scope: EditorScope, value: PostEditorDraft, committed: boolean, payload = JSON.stringify(value)) {
  const key = editorKey(scope);
  const result = db
    .prepare(
      `
    INSERT INTO editor_revisions (draft_key, post_id, title, payload, saved_at, committed) VALUES (?, ?, ?, ?, ?, ?)
  `,
    )
    .run(key, scope.postId ?? null, value.title.slice(0, 120), payload, now(), Number(committed));
  db.prepare(
    `
    DELETE FROM editor_revisions WHERE draft_key = ? AND id NOT IN (
      SELECT id FROM editor_revisions WHERE draft_key = ? ORDER BY id DESC LIMIT 20
    )
  `,
  ).run(key, key);
  return Number(result.lastInsertRowid);
}

/** 检查版本号和写入在同一事务中，防止旧标签页覆盖另一台设备的草稿。 */
export function saveEditorDraft(scope: EditorScope, value: PostEditorDraft, expectedId: number) {
  if (
    !isPostEditorDraft(value) ||
    value.content.length > 1_500_000 ||
    value.attachments.length > 100 ||
    value.referenceSnapshots.length > 50
  ) {
    return { ok: false as const, error: "草稿数据无效或超出长度限制" };
  }
  const payload = JSON.stringify(value);
  if (Buffer.byteLength(payload) > 2_000_000) return { ok: false as const, error: "草稿过大，请分段保存" };
  const key = editorKey(scope);
  return db
    .transaction(() => {
      const latest = db
        .prepare(
          `
      SELECT id, saved_at, committed FROM editor_revisions WHERE draft_key = ? ORDER BY id DESC LIMIT 1
    `,
        )
        .get(key) as { id: number; saved_at: string; committed: number } | undefined;
      if ((latest?.id ?? 0) !== expectedId) {
        return { ok: false as const, error: "服务器已有更新的版本，请先查看历史记录。", conflict: true };
      }

      if (latest && !latest.committed) {
        // 一分钟内连续输入合并为一个检查点，手动保存的版本始终独立保留。
        const previous = db
          .prepare("SELECT saved_at FROM editor_revisions WHERE draft_key = ? AND id < ? ORDER BY id DESC LIMIT 1")
          .get(key, latest.id) as { saved_at: string } | undefined;
        if (previous && Date.parse(latest.saved_at) - Date.parse(previous.saved_at) < 60_000) {
          db.prepare("DELETE FROM editor_revisions WHERE id = ?").run(latest.id);
        }
      }
      appendRevision(scope, value, false, payload);
      return { ok: true as const, revisions: listRevisions(scope) };
    })
    .immediate();
}

/** 与文章更新、附件及引用同步在同一个事务内调用。 */
export function recordPostRevision(post: Post, previous?: PostEditorDraft, newScope?: EditorScope) {
  const scope = { postId: post.id };
  if (!previous && newScope) {
    db.prepare("UPDATE editor_revisions SET draft_key = ?, post_id = ? WHERE draft_key = ?").run(
      editorKey(scope),
      post.id,
      editorKey(newScope),
    );
  } else if (
    previous &&
    !db.prepare("SELECT 1 FROM editor_revisions WHERE draft_key = ? AND committed = 1").get(editorKey(scope))
  ) {
    appendRevision(scope, previous, true);
  }
  appendRevision(scope, postDraft(post), true);
}
