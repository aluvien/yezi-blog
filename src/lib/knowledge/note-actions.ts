"use server";
import { db } from "@/lib/db/core";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { readNote, readNoteHistory, renderNote, setPublication, storeNote, trashNote } from "./notes";
import type { NoteInput, NoteResult } from "./types";
import { queryKnowledge } from "./queries";

async function blocked() {
  const epoch = currentDataEpoch();
  await requireAdmin();
  return dataWriteRejection(epoch);
}
export async function getNote(uuid: string) {
  await requireAdmin();
  return readNote(uuid);
}
export async function noteHistory(uuid: string) {
  await requireAdmin();
  return readNoteHistory(uuid);
}
export async function previewNote(markdown: string) {
  await requireAdmin();
  return renderNote(String(markdown).slice(0, 1800000));
}
export async function findLinks(q: string) {
  await requireAdmin();
  return queryKnowledge({ view: "all", q: String(q).slice(0, 120), limit: 12 }).items.map(({ uuid, title }) => ({
    uuid,
    title,
  }));
}
export async function saveNote(input: NoteInput): Promise<NoteResult> {
  const error = await blocked();
  if (error) return { ok: false, error };
  return storeNote(input);
}
export async function publishNote(uuid: string, version: number, publish: boolean): Promise<NoteResult> {
  const error = await blocked();
  if (error) return { ok: false, error };
  const result = setPublication(uuid, version, publish);
  if (result.ok) {
    revalidatePath("/life", "layout");
    revalidatePath("/admin/knowledge");
  }
  return result;
}
export async function deleteNote(uuid: string, version: number) {
  if (await blocked()) return false;
  const done = trashNote(uuid, version);
  if (done) {
    revalidatePath("/life", "layout");
    revalidatePath("/admin/trash");
    revalidatePath("/admin/knowledge");
  }
  return done;
}

export async function changeConnection(from: string, to: string, remove: boolean) {
  const error = await blocked();
  if (error) return error;
  if (typeof from !== "string" || typeof to !== "string" || from === to || typeof remove !== "boolean") return "关联无效。";

  if (remove) db.prepare("DELETE FROM knowledge_links WHERE from_uuid=? AND to_uuid=?").run(from, to);
  else {
    const result = db
      .prepare(
        `INSERT OR IGNORE INTO knowledge_links(from_uuid,to_uuid)
      SELECT a.uuid,b.uuid FROM knowledge_items a,knowledge_items b
      WHERE a.uuid=? AND b.uuid=? AND a.deleted_at IS NULL AND b.deleted_at IS NULL`,
      )
      .run(from, to);
    if (!result.changes) return "已有关联或内容已被移除。";
  }
  revalidatePath("/admin/knowledge");
  return "";
}
