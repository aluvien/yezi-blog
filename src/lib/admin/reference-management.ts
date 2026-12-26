import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/actions/posts";
import {
  db,
  getGithubRepository,
  getLifeEvent,
  getPost,
  getWork,
  isReferenceTargetType,
  listRelationsForReference,
} from "@/lib/db";
import {
  getReferenceLibraryItem,
  getReferencesByIds,
  updateReferenceLibraryCollection,
  updateReferenceSharing,
} from "@/lib/db/references";
import { listTopics, setItemTopics, topicIdsFor } from "@/lib/db/topics";
import type { ArticleReferenceArchiveJobState, ReferenceTargetType } from "@/lib/db/types";
import { parsePostTags } from "@/lib/post-tags";

export type ReferenceEdit = {
  category?: string;
  tags?: string;
  note?: string;
  recommendation?: string;
  visibility?: "private" | "public";
  topicIds?: number[];
};

export type BulkReferenceEdit =
  | { kind: "topic"; topicId: number }
  | { kind: "category"; category: string }
  | { kind: "visibility"; visibility: "private" | "public" }
  | { kind: "archive" };

export function refreshReferenceManagement() {
  for (const path of ["/admin", "/admin/references", "/admin/topics", "/references", "/life", "/topics"]) {
    revalidatePath(path);
  }
}

function validTopics(ids: number[]): boolean {
  if (!Array.isArray(ids)) return false;
  const available = new Set(listTopics().map((topic) => topic.id));
  return ids.every((id) => available.has(id));
}

function validVisibility(value: unknown): value is "public" | "private" {
  return value === "public" || value === "private";
}

export function editReference(id: number, edit: ReferenceEdit): ActionResult {
  if (!Number.isSafeInteger(id) || id < 1 || !edit) return { ok: false, error: "收藏不存在" };
  const { category, tags, note, recommendation, visibility, topicIds } = edit;
  if (category !== undefined && (typeof category !== "string" || category.length > 80))
    return { ok: false, error: "分类名称不能超过 80 个字符" };
  if (tags !== undefined && (typeof tags !== "string" || tags.length > 1000)) return { ok: false, error: "标签格式无效" };
  if (note !== undefined && (typeof note !== "string" || note.length > 2000))
    return { ok: false, error: "备注不能超过 2000 个字符" };
  if (recommendation !== undefined && (typeof recommendation !== "string" || recommendation.length > 600))
    return { ok: false, error: "推荐语不能超过 600 个字符" };
  if (visibility !== undefined && !validVisibility(visibility)) return { ok: false, error: "可见性无效" };
  return db
    .transaction((): ActionResult => {
      const current = getReferenceLibraryItem(id);
      if (!current) return { ok: false, error: "收藏不存在" };
      if (topicIds !== undefined && !validTopics(topicIds)) return { ok: false, error: "主题已变更，请刷新后重试" };
      if (category !== undefined || tags !== undefined || note !== undefined) {
        updateReferenceLibraryCollection(id, { category, tags, note });
      }
      if (visibility !== undefined || recommendation !== undefined) {
        updateReferenceSharing(id, visibility ?? current.visibility, recommendation);
      }
      if (topicIds !== undefined) setItemTopics("reference", id, [...new Set(topicIds)]);
      return { ok: true, message: "已保存收藏信息" };
    })
    .immediate();
}

export function bulkEditReferences(ids: number[], edit: BulkReferenceEdit): ActionResult {
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
    return { ok: false, error: "请选择有效的收藏" };
  }
  if (!edit || !["topic", "category", "visibility", "archive"].includes(edit.kind))
    return { ok: false, error: "批量操作无效" };
  if (edit.kind === "category" && (typeof edit.category !== "string" || edit.category.length > 80))
    return { ok: false, error: "分类名称无效" };
  if (edit.kind === "visibility" && !validVisibility(edit.visibility)) return { ok: false, error: "可见性无效" };
  const unique = [...new Set(ids)];
  return db
    .transaction((): ActionResult => {
      if (getReferencesByIds(unique).size !== unique.length) return { ok: false, error: "有收藏已被移除，请刷新后重试" };
      if (edit.kind === "topic" && !validTopics([edit.topicId])) return { ok: false, error: "主题已被移除，请重新选择" };
      for (const id of unique) {
        if (edit.kind === "topic") {
          setItemTopics("reference", id, [...new Set([...topicIdsFor("reference", id), edit.topicId])]);
        } else if (edit.kind === "visibility") {
          updateReferenceSharing(id, edit.visibility);
        } else {
          updateReferenceLibraryCollection(
            id,
            edit.kind === "archive" ? { status: "archived" } : { category: edit.category },
          );
        }
      }
      return { ok: true, message: `已更新 ${unique.length} 条收藏` };
    })
    .immediate();
}

export function referenceRelations(id: number) {
  return listRelationsForReference(id).map((relation) => {
    const { target_id: targetId, target_type: type } = relation;
    const title =
      type === "post"
        ? getPost(targetId)?.title
        : type === "life_event"
          ? getLifeEvent(targetId)?.title
          : type === "work"
            ? getWork(targetId)?.title
            : getGithubRepository(targetId)?.full_name;
    return { ...relation, title: title || `已移除的内容 #${targetId}` };
  });
}

export function referenceTargets(type: ReferenceTargetType, keyword: string) {
  if (!isReferenceTargetType(type)) return [];
  const query = String(keyword ?? "")
    .trim()
    .slice(0, 120);
  const source = {
    post: "posts",
    life_event: "life_events",
    work: "works",
    github_repository: "github_repositories",
  }[type];
  const column = type === "github_repository" ? "full_name" : "title";
  return db
    .prepare(
      `SELECT id, ${column} AS title FROM ${source}
    WHERE instr(lower(${column}), lower(?)) > 0 ORDER BY id DESC LIMIT 30`,
    )
    .all(query) as Array<{ id: number; title: string }>;
}

export function referencePageInfo(ids: number[]) {
  if (!ids.length) return new Map<number, { state: string | null; topics: string[] }>();
  const rows = db
    .prepare(
      `
    SELECT r.id, (SELECT j.state FROM article_reference_archive_jobs j WHERE j.url=r.url ORDER BY j.updated_at DESC,j.rowid DESC LIMIT 1) AS state,
      (SELECT json_group_array(t.name) FROM topic_items i JOIN topics t ON t.id=i.topic_id
        WHERE i.type='reference' AND i.item_id=r.id) AS topics
    FROM reference_library r WHERE r.id IN (${ids.map(() => "?").join(",")})
  `,
    )
    .all(...ids) as Array<{ id: number; state: string | null; topics: string }>;
  return new Map(rows.map((row) => [row.id, { state: row.state, topics: JSON.parse(row.topics) as string[] }]));
}

export function latestArchiveState(url: string) {
  return db
    .prepare(
      `SELECT state, error FROM article_reference_archive_jobs
    WHERE url=? ORDER BY updated_at DESC, rowid DESC LIMIT 1`,
    )
    .get(url) as { state: ArticleReferenceArchiveJobState; error: string } | undefined;
}

export function referenceEditDefaults(id: number) {
  const item = getReferenceLibraryItem(id);
  if (!item) return null;
  return {
    item,
    archive: latestArchiveState(item.url),
    tags: parsePostTags(item.tags).join(", "),
    topicIds: topicIdsFor("reference", id),
    relations: referenceRelations(id),
  };
}
