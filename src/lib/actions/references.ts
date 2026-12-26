"use server";

import { after } from "next/server";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { collectReference, retryReferenceParse } from "@/lib/admin/reference-inbox";
import { runArticleReferenceArchiveJob } from "@/lib/article-reference-archive-jobs";
import { bulkEditReferences, editReference, referenceTargets, refreshReferenceManagement, type BulkReferenceEdit, type ReferenceEdit } from "@/lib/admin/reference-management";
import type { ReferenceTargetType } from "@/lib/db/types";
import { requireAdmin } from "@/lib/auth";
import {
  addReferenceRelationEntry,
  deleteReference,
  deleteReferenceMany,
  removeReferenceRelationEntry,
  updateReferenceCollectionEntry,
  updateReferenceMetadata,
  type ReferenceCollectionFormInput,
} from "@/lib/admin/references";
import type { ActionResult } from "@/lib/actions/posts";

/** Server Action 入口：只做 Cookie 会话鉴权，业务逻辑在 @/lib/admin/references。 */

/** 更新独立引用的分类和标签，不影响文章正文中的引用快照。 */
export async function updateReferenceLibraryMetadataAction(id: number, formData: FormData): Promise<void> {
  await requireAdmin();
  const category = String(formData.get("category") ?? "").trim();
  const tags = String(formData.get("tags") ?? "");
  await updateReferenceMetadata(id, category, tags);
}

/** 更新收藏资料的分类、标签、备注、状态与收藏标记。 */
export async function updateReferenceCollectionAction(id: number, data: ReferenceCollectionFormInput): Promise<ActionResult> {
  await requireAdmin();
  return updateReferenceCollectionEntry(id, data);
}

export async function addReferenceRelationAction(input: { reference_id: number; target_type: string; target_id: number; context?: string }): Promise<ActionResult> {
  await requireAdmin();
  return addReferenceRelationEntry(input);
}

export async function removeReferenceRelationAction(input: { reference_id: number; target_type: string; target_id: number }): Promise<ActionResult> {
  await requireAdmin();
  return removeReferenceRelationEntry(input);
}

/** 只删除引用资料库记录，不改动已关联文章正文。 */
export async function deleteReferenceLibraryAction(id: number): Promise<ActionResult> {
  await requireAdmin();
  return deleteReference(id);
}

/** 批量删除引用资料库记录，不影响已经关联文章中的引用快照。 */
export async function deleteReferenceLibraryManyAction(ids: number[]): Promise<ActionResult> {
  await requireAdmin();
  return deleteReferenceMany(ids);
}


function scheduleParse(jobId: string) {
  after(async () => {
    await runArticleReferenceArchiveJob(jobId);
    refreshReferenceManagement();
  });
}

export async function collectReferenceAction(url: string): Promise<{ ok: true; id: number; existing: boolean; warning: string } | { ok: false; error: string }> {
  await requireAdmin();
  try {
    const { id, existing, jobId, error } = collectReference(url);
    if (jobId) scheduleParse(jobId);
    if (!existing) refreshReferenceManagement();
    return { ok: true, id, existing, warning: error };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "保存收藏失败" };
  }
}

export async function retryReferenceParseAction(id: number): Promise<ActionResult> {
  await requireAdmin();
  const request = retryReferenceParse(id);
  if (!request) return { ok: false, error: "收藏不存在" };
  if (request.jobId) scheduleParse(request.jobId);
  refreshReferenceManagement();
  if (request.error) return { ok: false, error: request.error };
  return { ok: true, message: "已开始重新解析" };
}

export async function editReferenceAction(id: number, edit: ReferenceEdit): Promise<ActionResult> {
  const epoch = currentDataEpoch();
  await requireAdmin();
  const error = dataWriteRejection(epoch);
  if (error) return { ok: false, error };
  const result = editReference(id, edit);
  if (result.ok) refreshReferenceManagement();
  return result;
}

export async function bulkEditReferencesAction(ids: number[], edit: BulkReferenceEdit): Promise<ActionResult> {
  const epoch = currentDataEpoch();
  await requireAdmin();
  const error = dataWriteRejection(epoch);
  if (error) return { ok: false, error };
  const result = bulkEditReferences(ids, edit);
  if (result.ok) refreshReferenceManagement();
  return result;
}

export async function searchReferenceTargetsAction(type: ReferenceTargetType, keyword: string) {
  await requireAdmin();
  return referenceTargets(type, keyword);
}
