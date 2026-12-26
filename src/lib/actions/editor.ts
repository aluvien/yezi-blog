"use server";

import { requireAdmin } from "@/lib/auth";
import { articleReferenceRowToSnapshot, getPost, listReferenceLibrary } from "@/lib/db";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { listRevisions, readRevision, saveEditorDraft, type EditorScope } from "@/lib/admin/editor-history";
import { outgoingPostLinks } from "@/lib/admin/editor-references";
import type { PostEditorDraft } from "@/lib/editor-draft";
import { uploadAbsolutePath } from "@/lib/uploads";
import { stat } from "node:fs/promises";

function validScope(scope: EditorScope) {
  return (
    scope &&
    (scope.origin === undefined || /^(note:[a-f0-9-]{36}|excerpt:\d+:\d+)$/.test(scope.origin)) &&
    (scope.postId === undefined || (Number.isSafeInteger(scope.postId) && scope.postId > 0 && getPost(scope.postId))) &&
    (scope.referenceId === undefined || (Number.isSafeInteger(scope.referenceId) && scope.referenceId > 0))
  );
}

export async function saveEditorDraftAction(scope: EditorScope, value: PostEditorDraft, expectedId: number) {
  const epoch = currentDataEpoch();
  await requireAdmin();
  const held = dataWriteRejection(epoch);
  if (held) return { ok: false as const, error: held };
  if (!validScope(scope)) return { ok: false as const, error: "文章不存在，请刷新页面。" };
  return saveEditorDraft(scope, value, expectedId);
}

export async function readEditorHistoryAction(scope: EditorScope, id: number) {
  await requireAdmin();
  if (!validScope(scope)) return null;
  const value = readRevision(scope, id);
  return value ? { value, revisions: listRevisions(scope) } : null;
}

export async function searchEditorReferencesAction(keyword: string, topicId?: number, favorite = false) {
  await requireAdmin();
  return listReferenceLibrary({
    keyword: String(keyword).slice(0, 120),
    topicId: Number.isSafeInteger(topicId) ? topicId : undefined,
    favorite: favorite === true ? true : undefined,
    fullText: true,
    limit: 12,
  }).map((item) => ({
    id: item.id,
    snapshot: articleReferenceRowToSnapshot({ ...item, post_id: 0 }),
    cached: Boolean(item.archive_captured_at),
    visibility: item.visibility,
    favorite: Boolean(item.favorite),
  }));
}

export async function inspectEditorContentAction(postId: number | undefined, content: string, cover: string | null) {
  await requireAdmin();
  const text = String(content).slice(0, 1_500_000);
  const paths = new Set<string>();
  if (cover?.startsWith("/uploads/")) paths.add(cover);
  for (const match of text.matchAll(
    /!\[[^\]]*\]\(\s*<?(\/uploads\/[^\s)>]+)|<img\b[^>]*?\bsrc=["'](\/uploads\/[^"']+)/gi,
  )) {
    paths.add(match[1] || match[2]);
    if (paths.size >= 100) break;
  }
  const missing = await Promise.all(
    [...paths].map(async (path) => {
      const file = uploadAbsolutePath(path);
      if (!file) return path;
      const info = await stat(file).catch(() => null);
      return info?.isFile() ? null : path;
    }),
  );
  return { missing: missing.filter((item) => item !== null), outgoing: outgoingPostLinks(postId, text) };
}
