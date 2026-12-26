import { normalizeArticleReferenceSnapshot } from "@/lib/article-reference";
import { normalizeReferenceUrl } from "@/lib/article-reference-normalize-url";
import { createArticleReferenceArchiveJob } from "@/lib/article-reference-archive-jobs";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { db } from "@/lib/db/core";
import {
  getReferenceLibraryItem,
  getReferenceLibraryItemByCanonicalUrl,
  recoverStaleArticleReferenceArchiveJobs,
  setReferenceParseState,
  upsertReferenceLibrarySnapshot,
} from "@/lib/db/references";

function enqueue(id: number, url: string) {
  try {
    const { job } = createArticleReferenceArchiveJob(url);
    setReferenceParseState(id, "pending");
    return { jobId: job.state === "queued" ? job.id : null, error: "" };
  } catch (error) {
    // 任务繁忙时仍提交收藏，保留错误和可重试入口。
    const message = error instanceof Error ? error.message : "创建归档任务失败";
    setReferenceParseState(id, "failed", message);
    return { jobId: null, error: message };
  }
}

/** 先落库并登记持久化任务。重复提交直接返回原记录。 */
export function collectReference(input: string) {
  const url = normalizeReferenceUrl(input);
  const snapshot = normalizeArticleReferenceSnapshot({ url, title: url, source: new URL(url).hostname });
  if (!snapshot.url) throw new Error("网址为空或过长");
  const rejection = dataWriteRejection(currentDataEpoch());
  if (rejection) throw new Error(rejection);
  return db
    .transaction(() => {
      const existing = getReferenceLibraryItemByCanonicalUrl(snapshot.url);
      if (existing) return { id: existing.id, existing: true, jobId: null, error: "" };
      const saved = upsertReferenceLibrarySnapshot(snapshot);
      return { id: saved.id, existing: false, ...enqueue(saved.id, saved.url) };
    })
    .immediate();
}

export function retryReferenceParse(id: number) {
  const rejection = dataWriteRejection(currentDataEpoch());
  if (rejection) throw new Error(rejection);
  return db
    .transaction(() => {
      const reference = getReferenceLibraryItem(id);
      if (!reference) return null;
      recoverStaleArticleReferenceArchiveJobs(new Date(Date.now() - 15 * 60 * 1000).toISOString());
      return enqueue(id, reference.url);
    })
    .immediate();
}
