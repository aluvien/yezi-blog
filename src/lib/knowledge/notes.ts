import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import { db, now } from "@/lib/db/core";
import { moveToTrash } from "@/lib/db/content-trash";
import { normalizePostTags, parsePostTags } from "@/lib/post-tags";
import type { NoteInput, NoteData, NoteResult } from "./types";

type StoredNote = Omit<NoteData, "tags" | "published"> & { tags: string; published: number };
const conflict = { ok: false, conflict: true, error: "笔记已在别处更新或移除，请保留当前内容并刷新核对。" } as const;

function decoded(row: StoredNote): NoteData {
  return { ...row, tags: parsePostTags(row.tags), published: !!row.published };
}
const joinNote = "FROM notes n JOIN knowledge_items k ON k.type='note' AND k.item_id=n.id AND k.deleted_at IS NULL";

export function readNote(uuid: string) {
  const row = db
    .prepare(
      `SELECT n.id,k.uuid,n.title,n.markdown,n.doc,n.tags,n.version,n.published_at IS NOT NULL AS published,
    n.updated_at AS updatedAt ${joinNote} WHERE k.uuid=?`,
    )
    .get(uuid) as StoredNote | undefined;
  return row ? decoded(row) : null;
}

export function readNoteHistory(uuid: string) {
  const rows = db
    .prepare(
      `SELECT n.id,k.uuid,r.title,r.markdown,r.doc,r.tags,r.version,0 AS published,r.saved_at AS updatedAt
    ${joinNote} JOIN note_revisions r ON r.note_id=n.id WHERE k.uuid=? ORDER BY r.version DESC LIMIT 20`,
    )
    .all(uuid) as StoredNote[];
  return rows.map(decoded);
}

// Public HTML is generated solely from the frozen Markdown snapshot. Never
// dereference a private knowledge link, even while the owner is previewing.
export function renderNote(markdown: string, media = new Set<string>()) {
  const html = marked.parse(markdown, { async: false, gfm: true });
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "del", "input"],
    allowedAttributes: {
      a: ["href", "rel"],
      img: ["src", "alt", "loading"],
      code: ["class"],
      input: ["type", "disabled", "checked"],
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (_, attrs) => {
        const href = attrs.href ?? "";
        if (!/^(https?:\/\/|mailto:|#|\/(posts|moments|life\/notes)\/)/i.test(href))
          return { tagName: "span", attribs: {} as Record<string, string> };
        return { tagName: "a", attribs: { href, rel: "noopener noreferrer" } };
      },
      input: (_, attrs) => ({
        tagName: "input",
        attribs: { type: "checkbox", disabled: "", ...("checked" in attrs ? { checked: "" } : {}) } as Record<
          string,
          string
        >,
      }),
      img: (_, attrs) => {
        const src = attrs.src ?? "";
        const id = src.match(/^\/api\/knowledge\/media\/([a-f0-9-]{36})$/i)?.[1];
        if (id) media.add(id);
        if (!id && !/^https:\/\//i.test(src)) return { tagName: "span", attribs: {} as Record<string, string> };
        return { tagName: "img", attribs: { src, alt: attrs.alt || "", loading: "lazy" } };
      },
    },
  });
}

export function getPublishedNote(uuid: string) {
  const row = db
    .prepare(
      `SELECT published_title AS title,published_markdown AS markdown,published_at AS publishedAt
    ${joinNote} WHERE k.uuid=? AND published_at IS NOT NULL`,
    )
    .get(uuid) as { title: string; markdown: string; publishedAt: string } | undefined;
  return row ? { title: row.title, html: renderNote(row.markdown), publishedAt: row.publishedAt } : null;
}

export function storeNote(input: NoteInput): NoteResult {
  if (
    !input ||
    typeof input.markdown !== "string" ||
    typeof input.title !== "string" ||
    typeof input.doc !== "string" ||
    !Array.isArray(input.tags) ||
    !input.tags.every((t) => typeof t === "string") ||
    (input.uuid !== undefined && (typeof input.uuid !== "string" || !input.uuid)) ||
    Buffer.byteLength(input.doc) + Buffer.byteLength(input.markdown) > 1_800_000
  )
    return { ok: false, error: "笔记格式不正确或内容过长。" };
  if (!input.title.trim() && !input.markdown.trim()) return { ok: false, error: "请写下笔记内容。" };
  if (input.doc) {
    try {
      if (JSON.parse(input.doc)?.type !== "doc") throw Error();
    } catch {
      return { ok: false, error: "文档格式无效。" };
    }
  }
  const title = (
    input.title.trim() ||
    input.markdown
      .trim()
      .split("\n", 1)[0]
      .replace(/^#+\s*|\\(?=\W)/g, "")
      .slice(0, 72) ||
    "无标题"
  ).slice(0, 240);
  const tags = JSON.stringify(normalizePostTags(input.tags));
  return db
    .transaction((): NoteResult => {
      const date = now();
      let uuid = input.uuid;
      if (uuid) {
        const current = readNote(uuid);
        if (!current || current.version !== input.version) return conflict;
        db.prepare(
          `INSERT INTO note_revisions(note_id,version,title,markdown,doc,tags,saved_at)
        SELECT id,version,title,markdown,doc,tags,updated_at FROM notes WHERE id=?`,
        ).run(current.id);
        db.prepare("DELETE FROM note_revisions WHERE note_id=? AND version <= ?").run(current.id, current.version - 20);
        db.prepare("UPDATE notes SET title=?,markdown=?,doc=?,tags=?,version=version+1,updated_at=? WHERE id=?").run(
          title,
          input.markdown,
          input.doc,
          tags,
          date,
          current.id,
        );
      } else {
        const row = db
          .prepare("INSERT INTO notes(title,markdown,doc,tags,created_at,updated_at) VALUES(?,?,?,?,?,?)")
          .run(title, input.markdown, input.doc, tags, date, date);
        uuid = db
          .prepare("SELECT uuid FROM knowledge_items WHERE type='note' AND item_id=?")
          .pluck()
          .get(row.lastInsertRowid) as string;
      }
      return { ok: true, note: readNote(uuid)! };
    })
    .immediate();
}

export function setPublication(uuid: string, version: number, publish: boolean): NoteResult {
  return db
    .transaction((): NoteResult => {
      const note = readNote(uuid);
      if (!note || note.version !== version || typeof publish !== "boolean") return conflict;
      const media = new Set<string>();
      if (publish) {
        renderNote(note.markdown, media);
        const exists = db.prepare("SELECT 1 FROM knowledge_media WHERE uuid=?");
        for (const key of media) if (!exists.get(key)) return { ok: false, error: "笔记图片缺失，请补齐图片后再发布。" };
      }
      db.prepare("DELETE FROM note_public_media WHERE note_id=?").run(note.id);
      const insert = db.prepare("INSERT INTO note_public_media(note_id,media_uuid) VALUES(?,?)");
      for (const key of media) insert.run(note.id, key);
      const date = now();
      db.prepare(
        "UPDATE notes SET published_at=?,published_title=?,published_markdown=?,version=version+1,updated_at=? WHERE id=?",
      ).run(publish ? date : null, publish ? note.title : "", publish ? note.markdown : "", date, note.id);
      if (!publish) db.prepare("UPDATE knowledge_items SET featured_order=0 WHERE uuid=?").run(uuid);
      return { ok: true, note: readNote(uuid)! };
    })
    .immediate();
}
export function trashNote(uuid: string, version: number) {
  return db
    .transaction(() => {
      const note = readNote(uuid);
      if (!note || note.version !== version) return false;
      moveToTrash("note", note.id);
      db.prepare("DELETE FROM notes WHERE id=?").run(note.id);
      return true;
    })
    .immediate();
}
