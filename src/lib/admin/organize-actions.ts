"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { modelArticles, organizeWithModel, similarArticles, type OrganizeArticle } from "./organize-analysis";

function selected(ids: number[]) {
  const safe = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 20);
  if (!safe.length) return [];
  return db
    .prepare(`SELECT id, title, summary FROM reference_library WHERE id IN (${safe.map(() => "?").join(",")})`)
    .all(...safe) as OrganizeArticle[];
}
export async function getOrganizeSuggestions(ids: number[], useModel: boolean) {
  await requireAdmin();
  const items = selected(ids);
  if (!items.length) return { similar: [], text: "", error: "请先选择收藏。" };
  const candidates = db
    .prepare("SELECT id, title, summary FROM reference_library ORDER BY updated_at DESC LIMIT 1000")
    .all() as OrganizeArticle[];
  const similar = similarArticles(items, candidates);
  if (!useModel) return { similar, text: "", error: "" };
  // The allowlisted projection prevents notes, URLs, and archived full text being sent.
  const safe = modelArticles(items).map((row, i) => ({ ...row, id: items[i].id }));
  const ai = await organizeWithModel(safe, {
    key: process.env.LLM_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim(),
    endpoint: process.env.LLM_API_URL,
    model: process.env.LLM_MODEL,
  });
  return { similar, ...ai };
}
export async function addSelectedToTopic(ids: number[], topicId: number) {
  const epoch = currentDataEpoch();
  await requireAdmin();
  const rejected = dataWriteRejection(epoch);
  if (rejected) return { error: rejected };
  const items = selected(ids);
  if (!items.length || !Number.isSafeInteger(topicId) || !db.prepare("SELECT 1 FROM topics WHERE id = ?").get(topicId))
    return { error: "请选择收藏和有效主题。" };
  db.transaction(() => {
    const add = db.prepare("INSERT OR IGNORE INTO topic_items(topic_id, type, item_id) VALUES (?, 'reference', ?)");
    for (const item of items) add.run(topicId, item.id);
  })();
  revalidatePath("/admin/topics");
  revalidatePath("/life");
  revalidatePath("/admin/references");
  return { error: "" };
}
