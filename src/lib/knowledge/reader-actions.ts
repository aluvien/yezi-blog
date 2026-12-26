"use server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { saveNote } from "@/lib/knowledge/note-actions";

export async function excerptToNote(id: number) {
  await requireAdmin();
  if (!Number.isSafeInteger(id) || id < 1) return { ok: false as const, error: "摘录不存在" };
  const row = db
    .prepare(
      `SELECT a.quote,a.note,r.title,r.url FROM reference_annotations a
    JOIN reference_library r ON r.id=a.reference_id WHERE a.id=?`,
    )
    .get(id) as { quote: string; note: string; title: string; url: string } | undefined;
  if (!row) return { ok: false as const, error: "摘录不存在" };
  const escaped = row.url.replace(/[<>\s]/g, encodeURIComponent);
  const markdown = [
    `> ${row.quote.replace(/\n/g, "\n> ")}`,
    row.note,
    `来源：[${row.title.replace(/[\[\]]/g, "")}](<${escaped}>)`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return saveNote({ title: row.title || "阅读摘录", markdown, doc: "", tags: [] });
}
