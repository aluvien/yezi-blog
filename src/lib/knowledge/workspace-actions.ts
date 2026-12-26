"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { db } from "@/lib/db/core";
import { isTopicType, saveTopic, setItemTopics } from "@/lib/db/topics";
import { updateReferenceLibraryCollection } from "@/lib/db/references";
import { collectReferenceAction } from "@/lib/actions/references";
import { validateCaptureLink } from "@/lib/capture-link";
import { saveNote } from "./note-actions";
import { queryKnowledge } from "./queries";

type Result = { ok: true; message: string; uuid?: string } | { ok: false; error: string };
type Item = { type: string; item_id: number };

async function authorize() {
  const epoch = currentDataEpoch();
  if (!(await getSession())) return "登录已过期，请重新登录后再试。";
  return dataWriteRejection(epoch);
}

function refresh() {
  for (const path of ["/admin/knowledge", "/life", "/admin", "/admin/topics", "/admin/references", "/references"]) {
    revalidatePath(path);
  }
}

function itemById(uuid: string) {
  return db.prepare("SELECT type, item_id FROM knowledge_items WHERE uuid=? AND deleted_at IS NULL").get(uuid) as
    | Item
    | undefined;
}

export async function captureKnowledge(kind: "link" | "text", input: string): Promise<Result> {
  const rejection = await authorize();
  if (rejection) return { ok: false, error: rejection };
  if (typeof input !== "string" || !input.trim()) return { ok: false, error: "请先输入要保存的内容。" };
  if (kind === "link") {
    const link = validateCaptureLink(input);
    if (!link.ok) return link;
    const result = await collectReferenceAction(link.url);
    if (!result.ok) return result;
    const uuid = db
      .prepare("SELECT uuid FROM knowledge_items WHERE type='reference' AND item_id=? AND deleted_at IS NULL")
      .pluck()
      .get(result.id) as string | undefined;
    if (!uuid) return { ok: false, error: "已保存，请刷新后查看。" };
    return {
      ok: true,
      uuid,
      message: result.existing ? "这条链接已在知识库中" : result.warning || "已私密收藏，正在解析网页",
    };
  }
  if (kind !== "text" || input.length > 20000) return { ok: false, error: "快速记录最多支持 20,000 个字符。" };
  const text = input.trim();
  // 快速记录保留输入的字面内容，避免 Markdown 符号改变原意。
  const markdown = text.replace(/[\\`*_[\]<>#~|]/g, "\\$&").replace(/^(\s*)([-+]|\d+\.)\s/gm, "$1\\$2 ");
  const result = await saveNote({ title: "", markdown, doc: "", tags: [] });
  if (!result.ok) return result;
  return { ok: true, uuid: result.note.uuid, message: "已保存到收集箱" };
}

export async function changeKnowledgeState(
  uuid: string,
  field: "starred" | "inbox" | "archived" | "read",
  enabled: boolean,
): Promise<Result> {
  const rejection = await authorize();
  if (rejection) return { ok: false, error: rejection };
  if (typeof enabled !== "boolean" || typeof uuid !== "string" || !["starred", "inbox", "archived", "read"].includes(field))
    return { ok: false, error: "操作无效。" };
  const result = db
    .transaction((): Result => {
      const item = itemById(uuid);
      if (!item) return { ok: false, error: "资料已移除，请刷新列表。" };
      if (field === "read") {
        if (item.type !== "reference") return { ok: false, error: "只有收藏可以标记阅读状态。" };
        updateReferenceLibraryCollection(item.item_id, { status: enabled ? "read" : "inbox" });
        return { ok: true, message: enabled ? "已标为读完" : "已标为待读" };
      }
      // The storage triggers synchronize favorite state and bump the item version.
      db.prepare(`UPDATE knowledge_items SET ${field}=? WHERE uuid=?`).run(Number(enabled), uuid);
      const messages = {
        starred: enabled ? "已加星标" : "已取消星标",
        inbox: enabled ? "已放回收集箱" : "已完成整理",
        archived: enabled ? "已归档" : "已取消归档",
      };
      return { ok: true, message: messages[field] };
    })
    .immediate();
  if (result.ok) refresh();
  return result;
}

export async function saveWorkspaceTopic(form: FormData): Promise<Result> {
  const rejection = await authorize();
  if (rejection) return { ok: false, error: rejection };
  const name = String(form.get("name") || "").trim();
  const id = Number(form.get("id") || 0);
  const order = Number(form.get("order") || 0);
  const visibility = form.get("visibility") === "public" ? "public" : "private";
  if (!name || name.length > 50 || !Number.isSafeInteger(id) || id < 0 || !Number.isSafeInteger(order))
    return { ok: false, error: "请检查主题名称和顺序。" };
  try {
    if (id && !db.prepare("SELECT 1 FROM topics WHERE id=?").get(id)) return { ok: false, error: "主题已移除。" };
    saveTopic(name, visibility, order, id || undefined);
    refresh();
    return { ok: true, message: id ? "已更新主题" : "已创建主题" };
  } catch {
    return { ok: false, error: "无法保存，请检查主题名称是否重复。" };
  }
}

export async function saveWorkspaceDetails(uuid: string, form: FormData): Promise<Result> {
  const rejection = await authorize();
  if (rejection) return { ok: false, error: rejection };
  const topics = form.getAll("topic").map(Number);
  if (topics.length > 200 || !topics.every((id) => Number.isSafeInteger(id) && id > 0))
    return { ok: false, error: "请检查所选主题。" };
  try {
    const result = db
      .transaction((): Result => {
        const item = itemById(uuid);
        if (!item || !isTopicType(item.type)) return { ok: false, error: "资料已移除。" };
        setItemTopics(item.type, item.item_id, topics);
        db.prepare("UPDATE knowledge_items SET updated_at=?,version=version+1 WHERE uuid=?").run(
          new Date().toISOString(),
          uuid,
        );
        return { ok: true, message: "已保存" };
      })
      .immediate();
    if (result.ok) refresh();
    return result;
  } catch {
    return { ok: false, error: "保存失败，请刷新后检查主题是否仍然存在。" };
  }
}

export async function searchWorkspace(input: string) {
  if (!(await getSession())) return { ok: false as const, error: "登录已过期，请重新登录。" };
  const q = typeof input === "string" ? input.trim().slice(0, 120) : "";
  if (!q) return { ok: true as const, items: [] };
  const items = queryKnowledge({ view: "all", q, limit: 8 }).items.map(
    ({ uuid, title, type, public: visible, excerpt }) => ({ uuid, title, type, visible, excerpt }),
  );
  return { ok: true as const, items };
}
