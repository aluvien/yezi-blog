"use server";

import { requireAdmin } from "@/lib/auth";
import { topicLabels } from "@/lib/db/topics";
import { queryKnowledge } from "@/lib/knowledge/queries";

/** Private search requires the same session as all other administrative operations. */
export async function searchKnowledgeAction(query: string) {
  await requireAdmin();
  const keyword = typeof query === "string" ? query.trim().slice(0, 120) : "";
  if (!keyword) return [];
  const { items } = queryKnowledge({ q: keyword, view: "all", limit: 20 });
  return items.map((item) => {
    const href =
      item.type === "note"
        ? `/admin/knowledge?item=${encodeURIComponent(item.uuid)}`
        : item.type === "post"
          ? `/admin/posts/${item.id}/edit`
          : item.type === "moment"
            ? `/admin/moments/${item.id}/edit`
            : item.type === "reference"
              ? `/admin/references?id=${item.id}`
              : item.type === "work"
                ? "/admin/works"
                : item.type === "life_event"
                  ? `/admin/life/milestones/${item.id}/edit`
                  : "/admin/life/github";
    return {
      key: `${item.type}:${item.id}`,
      title: item.title || "无标题",
      type: topicLabels[item.type],
      public: !!item.public,
      href,
    };
  });
}

const PUBLIC_SQL: Record<string, string> = {
  post: "EXISTS(SELECT 1 FROM posts WHERE id=k.item_id AND status='published')",
  moment: "EXISTS(SELECT 1 FROM moments WHERE id=k.item_id)",
  reference: "EXISTS(SELECT 1 FROM reference_library WHERE id=k.item_id AND visibility='public')",
  note: "EXISTS(SELECT 1 FROM notes WHERE id=k.item_id AND published_at IS NOT NULL)",
  work: "EXISTS(SELECT 1 FROM works WHERE id=k.item_id)",
  life_event: "EXISTS(SELECT 1 FROM life_events WHERE id=k.item_id)",
  github_repository: "EXISTS(SELECT 1 FROM github_repositories WHERE id=k.item_id AND visibility='public')",
};

/** Batch updates apply to selected existing items only, inside one transaction. */
export async function updateKnowledgeBatchAction(
  ids: string[],
  operation: string,
  value: number,
  confirmPublic = false,
): Promise<{ ok: boolean; error?: string }> {
  const { db } = await import("@/lib/db/core");
  const { currentDataEpoch, dataWriteRejection } = await import("@/lib/cloud-restore-guard");
  const { revalidatePath } = await import("next/cache");
  const epoch = currentDataEpoch();
  await requireAdmin();
  const rejection = dataWriteRejection(epoch);
  if (rejection) return { ok: false, error: rejection };
  const valid = Array.isArray(ids)
    ? [...new Set(ids.filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))]
    : [];
  if (!valid.length || valid.length > 50 || valid.length !== ids.length)
    return { ok: false, error: "请选择 1 至 50 条有效资料。" };
  try {
    db.transaction(() => {
      const get = db.prepare("SELECT type,item_id FROM knowledge_items WHERE uuid=? AND deleted_at IS NULL");
      const rows = valid.map((id) => {
        const row = get.get(id) as { type: string; item_id: number } | undefined;
        if (!row) throw new Error("资料已被移除。");
        return { id, ...row };
      });
      if (operation === "topic") {
        if (!Number.isSafeInteger(value) || !db.prepare("SELECT 1 FROM topics WHERE id=?").get(value))
          throw new Error("主题不存在。");
        const insert = db.prepare("INSERT OR IGNORE INTO topic_items(topic_id,type,item_id) VALUES(?,?,?)");
        for (const row of rows) insert.run(value, row.type, row.item_id);
      } else if (["starred", "inbox", "archived", "in_life"].includes(operation)) {
        if (![0, 1].includes(value)) throw new Error("无效操作。");
        const update = db.prepare(
          `UPDATE knowledge_items SET ${operation}=?,version=version+1,updated_at=datetime('now') WHERE uuid=?`,
        );
        for (const row of rows) update.run(value, row.id);
      } else if (operation === "reference-visibility") {
        if (![0, 1].includes(value) || (value === 1 && !confirmPublic)) throw new Error("请确认公开收藏。");
        if (rows.some((row) => row.type !== "reference")) throw new Error("只能对收藏批量设置公开状态。");
        const update = db.prepare("UPDATE reference_library SET visibility=?,updated_at=datetime('now') WHERE id=?");
        for (const row of rows) update.run(value ? "public" : "private", row.item_id);
      } else if (operation === "featured") {
        if (!Number.isSafeInteger(value) || value < 0 || value > 3 || rows.length !== 1)
          throw new Error("请选择一条资料及精选位置。");
        const row = rows[0];
        const predicate = PUBLIC_SQL[row.type];
        if (
          value &&
          (!predicate || !db.prepare(`SELECT 1 FROM knowledge_items k WHERE k.uuid=? AND (${predicate})`).get(row.id))
        )
          throw new Error("仅已公开内容可以设置为精选。");
        if (value)
          db.prepare("UPDATE knowledge_items SET featured_order=0 WHERE featured_order=? AND uuid<>?").run(value, row.id);
        db.prepare(
          "UPDATE knowledge_items SET featured_order=?, in_life=CASE WHEN ? > 0 THEN 1 ELSE in_life END WHERE uuid=?",
        ).run(value, value, row.id);
      } else throw new Error("不支持此操作。");
    }).immediate();
    for (const path of ["/admin/knowledge", "/life", "/admin/library", "/admin/life/display", "/admin/references", "/admin/topics"])
      revalidatePath(path);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "操作失败，请重试。" };
  }
}
