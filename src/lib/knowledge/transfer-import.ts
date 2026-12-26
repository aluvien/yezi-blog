import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { normalizeReferenceUrl } from "@/lib/article-reference-normalize-url";
import { normalizeArticleReferenceSnapshot } from "@/lib/article-reference";
import { getProjectRoot } from "@/lib/uploads";
import { detectSafeRasterImageMime } from "@/lib/image-signature";
import { gunzipSync } from "node:zlib";
import { renderNote } from "./notes";
import { validateKnowledgeImage, isKnowledgeMediaId } from "./media";
import { parseRecord, sha256, validUuid, privateImageId, type RecordData } from "./transfer-format";
import {
  content,
  dataFor,
  historyFields,
  stateFields,
  readingFields,
  annotationFields,
  archiveFields,
  topicFields,
  type ContentType,
} from "./transfer-export";
import type { Bundle, TransferEntry, TransferFile } from "./transfer-package";
import { fileDigest } from "./transfer-package";

type Local = { uuid: string; type: string; item_id: number; deleted_at: string | null };
type Result = "new" | "snapshot" | "duplicate" | "conflict";
type Decision = { item: TransferEntry; action: Result; existing?: Local };
export type Preview = {
  added: number;
  snapshots: number;
  duplicates: number;
  conflicts: number;
  invalid: number;
  topics: number;
  links: number;
  files: number;
  publicCount: number;
  publicTopics: number;
  sample: { title: string; status: string }[];
  warnings: string[];
};

function fail(reason: string): never {
  throw new Error(reason);
}
function parseFields(value: unknown, keys: string) {
  return parseRecord(value, keys.split(" "));
}
function validateData(item: TransferEntry) {
  if (!Object.hasOwn(content, item.type)) fail("未知知识类型。");
  const type = item.type as ContentType;
  item.data = parseFields(item.data, content[type][1]);
  item.state = parseFields(item.state, stateFields);
  if (item.media !== undefined && (!Array.isArray(item.media) || item.media.some((name) => typeof name !== "string"))) {
    fail("附件引用无效。");
  }
  const data = item.data;
  if (item.state.version !== undefined && (!Number.isSafeInteger(item.state.version) || Number(item.state.version) < 1)) {
    fail("条目版本无效。");
  }
  for (const key of ["starred", "inbox", "in_life", "archived"]) {
    if (item.state[key] !== undefined && ![0, 1].includes(Number(item.state[key]))) fail("条目状态无效。");
  }
  if (item.state.featured_order !== undefined && ![0, 1, 2, 3].includes(Number(item.state.featured_order)))
    fail("精选顺序无效。");
  if (data.tags !== undefined) {
    const tags: unknown = JSON.parse(String(data.tags));
    if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string")) fail("标签格式无效。");
  }
  if (type === "note") {
    if (
      typeof data.title !== "string" ||
      typeof data.markdown !== "string" ||
      typeof data.doc !== "string" ||
      !Number.isSafeInteger(data.version) ||
      Number(data.version) <= 0
    )
      fail("笔记内容无效。");
    if (item.history !== undefined && (!Array.isArray(item.history) || item.history.length > 20))
      fail("笔记版本数量无效。");
    item.history = item.history?.map((row) => parseFields(row, historyFields));
    const versions = new Set<number>();
    for (const row of item.history ?? []) {
      if (
        !Number.isSafeInteger(row.version) ||
        Number(row.version) <= 0 ||
        versions.has(Number(row.version)) ||
        typeof row.title !== "string" ||
        typeof row.markdown !== "string" ||
        typeof row.doc !== "string" ||
        typeof row.tags !== "string" ||
        typeof row.saved_at !== "string"
      )
        fail("笔记历史版本无效。");
      versions.add(Number(row.version));
    }
    if (data.doc) {
      const doc = JSON.parse(data.doc);
      if (doc?.type !== "doc" || !Array.isArray(doc.content)) fail("笔记文档格式不支持。");
    }
  }
  if (type !== "reference") return;
  if (data.parse_status === "pending") {
    data.parse_status = "failed";
    data.parse_error = "请重新解析导入的收藏。";
  }
  data.url = normalizeReferenceUrl(data.url);
  data.canonical_url = normalizeReferenceUrl(data.canonical_url || data.url);
  if (typeof data.title !== "string" || !["private", "public"].includes(String(data.visibility))) fail("收藏格式无效。");
  if (data.cover) {
    try {
      data.cover = normalizeReferenceUrl(data.cover);
    } catch {
      data.cover = "";
    }
  }
  if (item.reading) {
    item.reading = parseFields(item.reading, readingFields);
    if (!(Number(item.reading.progress) >= 0 && Number(item.reading.progress) <= 1)) fail("阅读进度无效。");
  }
  if (item.annotations) {
    if (!Array.isArray(item.annotations) || item.annotations.length > 10_000) fail("批注格式或数量无效。");
    item.annotations = item.annotations.map((row) => parseFields(row, annotationFields));
    for (const row of item.annotations) {
      if (
        !Number.isSafeInteger(row.start_offset) ||
        Number(row.start_offset) < 0 ||
        typeof row.quote !== "string" ||
        typeof row.note !== "string" ||
        row.note.length > 2000 ||
        row.quote.length > 2000
      )
        fail("批注内容无效。");
    }
  }
  if (item.archive) {
    item.archive = parseFields(item.archive, archiveFields);
    const key = sha256(String(item.archive.canonical_url));
    if (
      normalizeReferenceUrl(item.archive.canonical_url) !== data.canonical_url &&
      normalizeReferenceUrl(item.archive.url) !== data.url
    ) {
      fail("阅读归档与收藏来源不符。");
    }
    if (item.archive.raw_path && item.archive.raw_path !== "data/reference-archives/" + key + ".html.gz")
      fail("归档文件位置无效。");
    if (item.archive.raw_path && !item.media?.includes("reference-archives/" + key + ".html.gz"))
      fail("阅读归档缺少原始网页。");
  }
}

function title(item: TransferEntry) {
  return String(
    item.data.title || item.data.custom_title || item.data.full_name || item.data.content || item.data.url || "无标题",
  ).slice(0, 180);
}
function isPublic(item: TransferEntry) {
  return item.type === "reference" ? item.data.visibility === "public" : item.type === "note" && !!item.data.published_at;
}
function project(item: TransferEntry, files: Map<string, TransferFile>) {
  const data = item.data;
  const source = String(data.repo_url || data.link || data.slug || data.occurred_at || data.created_at || "");
  const context = "原始类型 " + item.type + " · " + item.uuid + (source ? " · " + source : "");
  let body = String(data.content || data.custom_description || data.description || "");
  const attachments: string[] = [];
  for (const name of item.media ?? []) {
    if (!name.startsWith("uploads/")) continue;
    const file = files.get(name)!;
    const original = "/" + name;
    if (file.mime?.startsWith("image/")) {
      const replacement = "/api/knowledge/media/" + privateImageId(file.sha256);
      body = body.split(original).join(replacement);
      if (!body.includes(replacement)) attachments.push("![](" + replacement + ")");
    } else {
      attachments.push("附件 " + path.posix.basename(name) + " · /api/admin/knowledge/transfer?asset=" + file.sha256);
    }
  }
  if (attachments.length) body += "\n\n" + attachments.join("\n\n");
  const extra = Object.entries(data).filter(
    ([key, value]) => value && !["content", "description", "custom_description", "title", "tags"].includes(key),
  );
  const details = extra.map(([key, value]) => key + " = " + String(value).replace(/[\r\n]+/g, " ")).join("\n");
  return {
    title: title(item),
    markdown: [
      context,
      body,
      details
        ? "原始信息\n\n" +
          details
            .split("\n")
            .map((line) => "    " + line)
            .join("\n")
        : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    tags: data.tags || "[]",
    doc: "",
    created_at: data.created_at || data.registered_at || new Date().toISOString(),
    updated_at: data.updated_at || data.created_at || new Date().toISOString(),
    version: 1,
  };
}

function match(db: Database.Database, item: TransferEntry, seen: Map<string, TransferEntry>): Decision {
  const existing = db.prepare("SELECT uuid,type,item_id,deleted_at FROM knowledge_items WHERE uuid=?").get(item.uuid) as
    | Local
    | undefined;
  if (existing) {
    const current =
      existing.type === item.type && !existing.deleted_at
        ? dataFor(db, existing.type as ContentType, existing.item_id)
        : undefined;
    const same = current && Object.entries(item.data).every(([key, value]) => current[key] === value);
    return { item, action: same ? "duplicate" : "conflict", existing };
  }
  if (item.type === "reference") {
    const url = String(item.data.canonical_url);
    if (seen.has(url)) return { item, action: "duplicate" };
    seen.set(url, item);
    const duplicate = db
      .prepare(
        `SELECT k.uuid,k.type,k.item_id,k.deleted_at FROM reference_library r
      JOIN knowledge_items k ON k.type='reference' AND k.item_id=r.id WHERE r.canonical_url=? OR r.url=? OR r.url=? LIMIT 1`,
      )
      .get(url, item.data.url, url) as Local | undefined;
    if (duplicate) return { item, action: "duplicate", existing: duplicate };
  }
  if (item.type === "post" || item.type === "github_repository") {
    const key = item.type === "post" ? "slug" : "full_name";
    const table = content[item.type][0];
    const existing = db
      .prepare(
        `SELECT k.uuid,k.type,k.item_id,k.deleted_at FROM ${table} c JOIN knowledge_items k
      ON k.type=? AND k.item_id=c.id WHERE c.${key}=? AND k.deleted_at IS NULL`,
      )
      .get(item.type, item.data[key]) as Local | undefined;
    if (existing) return { item, action: "duplicate", existing };
  }
  return { item, action: ["reference", "note"].includes(item.type) ? "new" : "snapshot" };
}

export function analyzeBundle(db: Database.Database, bundle: Bundle, invalid = 0, duplicates = 0, warnings: string[] = []) {
  const preview: Preview = {
    added: 0,
    snapshots: 0,
    duplicates,
    conflicts: 0,
    invalid,
    topics: bundle.topics.length,
    links: bundle.links.length,
    files: bundle.files.length,
    publicCount: 0,
    publicTopics: 0,
    sample: [],
    warnings,
  };
  const seen = new Map<string, TransferEntry>();
  const files = new Set(bundle.files.map((file) => file.name));
  const ids = new Set<string>();
  const decisions: Decision[] = [];
  for (const item of bundle.items) {
    if (ids.has(item.uuid) || !validUuid(item.uuid)) fail("条目标识重复或无效。");
    ids.add(item.uuid);
    validateData(item);
    if (item.media?.some((name) => !files.has(name))) fail("知识条目引用了缺失的附件。");
    const decision = match(db, item, seen);
    const action = decision.action;
    decisions.push(decision);
    if (action === "new") preview.added++;
    if (action === "snapshot") preview.snapshots++;
    if (action === "conflict") preview.conflicts++;
    if (action === "duplicate") preview.duplicates++;
    if (action === "new" && isPublic(item)) preview.publicCount++;
    if (preview.sample.length < 12) preview.sample.push({ title: title(item), status: action });
  }
  const topics = new Set<string>();
  for (const topic of bundle.topics) {
    parseFields(topic, topicFields);
    if (
      typeof topic.name !== "string" ||
      !topic.name.trim() ||
      topic.name.length > 50 ||
      typeof topic.slug !== "string" ||
      !topic.slug ||
      topics.has(topic.slug) ||
      !Number.isSafeInteger(topic.sort_order) ||
      !["public", "private"].includes(String(topic.visibility))
    )
      fail("主题数据无效。");
    topics.add(topic.slug);
    if (
      topic.visibility === "public" &&
      !db.prepare("SELECT 1 FROM topics WHERE slug=? OR name=?").get(topic.slug, topic.name)
    )
      preview.publicTopics++;
  }
  for (const member of bundle.members) {
    if (!topics.has(member?.topic) || !ids.has(member.uuid)) fail("主题成员缺少对应条目。");
  }
  for (const edge of bundle.links) {
    if (
      !ids.has(edge?.from) ||
      !ids.has(edge.to) ||
      edge.from === edge.to ||
      (edge.context !== undefined && typeof edge.context !== "string")
    )
      fail("知识关联无效。");
  }
  return { preview, decisions };
}

function insert(db: Database.Database, table: string, row: RecordData) {
  const keys = Object.keys(row);
  return Number(
    db
      .prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
      .run(...keys.map((key) => row[key])).lastInsertRowid,
  );
}

function attachMetadata(db: Database.Database, decision: Decision, id: number, restorePublic: boolean) {
  const { item, action } = decision;
  const type = action === "snapshot" ? "note" : item.type;
  const state = item.state;
  const featured =
    restorePublic &&
    isPublic(item) &&
    Number(state.featured_order) > 0 &&
    !db.prepare("SELECT 1 FROM knowledge_items WHERE featured_order=? AND deleted_at IS NULL").get(state.featured_order)
      ? Number(state.featured_order)
      : 0;
  db.prepare(
    `UPDATE knowledge_items SET uuid=?,starred=?,inbox=?,archived=?,in_life=?,featured_order=?,version=?,updated_at=?
    WHERE type=? AND item_id=?`,
  ).run(
    item.uuid,
    Number(state.starred ?? 0),
    Number(state.inbox ?? 1),
    Number(state.archived ?? 0),
    Number(state.in_life ?? 0),
    featured,
    Number(state.version || 1),
    state.updated_at || new Date().toISOString(),
    type,
    id,
  );
  return { uuid: item.uuid, type, item_id: id, deleted_at: null };
}

function restoreEntry(db: Database.Database, decision: Decision, restorePublic: boolean, files: Map<string, TransferFile>) {
  const { item, action } = decision;
  const data = { ...item.data };
  const publish = restorePublic && isPublic(item);
  let id: number;
  if (action === "snapshot") {
    id = insert(db, "notes", project(item, files));
  } else if (item.type === "note") {
    if (!publish) {
      data.published_at = null;
      data.published_title = "";
      data.published_markdown = "";
    }
    id = insert(db, "notes", data);
    for (const row of item.history ?? []) insert(db, "note_revisions", { ...row, note_id: id });
    if (publish) {
      const media = new Set<string>();
      renderNote(String(data.published_markdown), media);
      for (const key of media) {
        if (!isKnowledgeMediaId(key) || !item.media?.includes("knowledge-media/" + key)) fail("公开版本的图片缺失。");
        db.prepare("INSERT OR IGNORE INTO note_public_media(note_id,media_uuid) VALUES(?,?)").run(id, key);
      }
    }
  } else {
    data.visibility = publish ? "public" : "private";
    id = insert(db, "reference_library", data);
    if (
      item.archive &&
      !db.prepare("SELECT 1 FROM article_reference_archives WHERE canonical_url=?").get(item.archive.canonical_url)
    ) {
      insert(db, "article_reference_archives", item.archive);
    }
    if (item.reading) insert(db, "reference_reading", { ...item.reading, reference_id: id });
    for (const row of item.annotations ?? []) insert(db, "reference_annotations", { ...row, reference_id: id });
  }
  return attachMetadata(db, decision, id, restorePublic);
}

export async function checkMedia(bundle: Bundle, directory: string) {
  const files = new Map(bundle.files.map((file) => [file.name, file]));
  for (const item of bundle.items) {
    if (item.type === "note") {
      const media = new Set<string>();
      for (const row of [item.data, ...(item.history ?? [])]) {
        renderNote(String(row.markdown), media);
        if (row.published_markdown) renderNote(String(row.published_markdown), media);
      }
      for (const id of media) if (!item.media?.includes("knowledge-media/" + id)) fail("知识包缺少笔记图片。");
    }
    for (const name of item.media ?? []) {
      const file = files.get(name);
      if (!file) fail("缺少关联文件。");
      const source = path.join(directory, "files", file.sha256);
      if (name.startsWith("knowledge-media/")) {
        if (!isKnowledgeMediaId(name.slice(16))) fail("笔记媒体标识无效。");
        await validateKnowledgeImage(fs.readFileSync(source), String(file.mime));
        continue;
      }
      if (name.startsWith("uploads/")) {
        const raw = fs.readFileSync(source);
        const mime = detectSafeRasterImageMime(raw);
        if (mime && mime !== "image/x-icon") {
          await validateKnowledgeImage(raw, mime);
          file.mime = mime;
        } else file.mime = "application/octet-stream";
        continue;
      }
      if (name === "knowledge-files/" + file.sha256 && item.type === "note") continue;
      const key = sha256(String(item.archive?.canonical_url));
      if (item.type !== "reference" || !item.archive) fail("无效的归档文件。");
      if (name === "reference-archives/" + key + ".html.gz" && item.archive.raw_path === "data/" + name) {
        gunzipSync(fs.readFileSync(source), { maxOutputLength: 16 * 1024 * 1024 });
        continue;
      }
      const image = name.match(/^ref\/([a-f0-9]{64})\/[a-f0-9]{64}\.(png|jpe?g|webp|gif|avif|svg)$/);
      if (!image || image[1] !== key) fail("归档图片格式或来源无效。");
      const bytes = fs.readFileSync(source);
      if (image[2] === "svg") {
        // Only the archive renderer's self-contained diagrams are eligible. No links,
        // active content, namespaces, dynamic CSS or external resources.
        const svg = bytes.toString("utf8");
        if (
          !svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') ||
          !svg.endsWith("</svg>") ||
          /<(?!\/?(?:svg|defs|marker|path|style|text|polygon|rect)(?:[\s/>]))/.test(svg) ||
          /<[^>]*(?:\s(?:on\w+|[\w:-]*href|src|style|xml:base)\s*=|&#|\\)|@import|url\s*\((?!#arrow\))/i.test(svg) ||
          Array.from(svg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)).some(([, css]) => /[\\&@<]|url\s*\(/i.test(css))
        )
          fail("归档流程图包含不安全的元素。");
        continue;
      }
      const mime = detectSafeRasterImageMime(bytes);
      if (mime !== "image/" + (image[2] === "jpg" ? "jpeg" : image[2])) fail("归档图片格式或来源无效。");
      await validateKnowledgeImage(bytes, mime);
    }
  }
}

function installFile(db: Database.Database, file: TransferFile, directory: string, written: string[]) {
  // Blog uploads only belong to the private snapshot and must never be written into the public web directory.
  const name = file.name.startsWith("uploads/")
    ? file.mime?.startsWith("image/")
      ? "knowledge-media/" + privateImageId(file.sha256)
      : "knowledge-files/" + file.sha256
    : file.name;
  const target = path.join(getProjectRoot(), "data", name);
  const source = path.join(directory, "files", file.sha256);
  if (fs.existsSync(target)) {
    if (!fs.lstatSync(target).isFile() || fileDigest(target).sha256 !== file.sha256) fail("附件和本机已有文件冲突。");
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    written.push(target);
    fs.chmodSync(target, 0o600);
  }
  if (name.startsWith("knowledge-media/")) {
    db.prepare("INSERT OR IGNORE INTO knowledge_media(uuid,mime,size,created_at) VALUES(?,?,?,?)").run(
      name.slice(16),
      file.mime,
      file.size,
      new Date().toISOString(),
    );
  }
}

export function importBundle(db: Database.Database, bundle: Bundle, directory: string, restorePublic = false) {
  const written: string[] = [];
  try {
    return db
      .transaction(() => {
        const { decisions, preview } = analyzeBundle(db, bundle);
        const files = new Map(bundle.files.map((file) => [file.name, file]));
        const ids = new Map<string, Local>();
        const added = new Set<string>();
        for (const decision of decisions) {
          const { item, action, existing } = decision;
          if (action === "duplicate" || action === "conflict") {
            if (existing && !existing.deleted_at && existing.type === item.type) ids.set(item.uuid, existing);
            continue;
          }
          for (const name of item.media ?? []) installFile(db, files.get(name)!, directory, written);
          ids.set(item.uuid, restoreEntry(db, decision, restorePublic, files));
          added.add(item.uuid);
        }
        const topics = new Map<string, number>();
        for (const topic of bundle.topics) {
          const existing = db
            .prepare("SELECT id FROM topics WHERE name=? OR slug=? LIMIT 1")
            .get(topic.name, topic.slug) as { id: number } | undefined;
          const id =
            existing?.id ?? insert(db, "topics", { ...topic, visibility: restorePublic ? topic.visibility : "private" });
          topics.set(String(topic.slug), id);
        }
        for (const member of bundle.members) {
          const item = ids.get(member.uuid);
          if (!item || !added.has(member.uuid)) continue;
          db.prepare("INSERT OR IGNORE INTO topic_items(topic_id,type,item_id) VALUES(?,?,?)").run(
            topics.get(member.topic),
            item.type,
            item.item_id,
          );
        }
        for (const edge of bundle.links) {
          const from = ids.get(edge.from);
          const to = ids.get(edge.to);
          if (!from || !to || from.uuid === to.uuid || (!added.has(edge.from) && !added.has(edge.to))) continue;
          if (
            edge.context !== undefined &&
            from.type === "reference" &&
            ["post", "work", "life_event", "github_repository"].includes(to.type)
          ) {
            db.prepare(
              "INSERT OR IGNORE INTO reference_relations(reference_id,target_type,target_id,context,created_at) VALUES(?,?,?,?,?)",
            ).run(from.item_id, to.type, to.item_id, edge.context, new Date().toISOString());
          } else {
            db.prepare("INSERT OR IGNORE INTO knowledge_links(from_uuid,to_uuid) VALUES(?,?)").run(from.uuid, to.uuid);
          }
        }
        return preview;
      })
      .immediate();
  } catch (error) {
    for (const target of written) fs.unlinkSync(target);
    throw error;
  }
}

export function bookmarkEntry(bookmark: {
  uuid: string;
  url: string;
  title: string;
  category: string;
  note: string;
}): TransferEntry {
  const normalized = normalizeArticleReferenceSnapshot({ ...bookmark, source: new URL(bookmark.url).hostname });
  const now = new Date().toISOString();
  return {
    uuid: bookmark.uuid,
    type: "reference",
    state: { inbox: 1 },
    data: {
      title: normalized.title,
      url: normalized.url,
      canonical_url: normalized.canonicalUrl,
      source_name: normalized.source,
      category: bookmark.category,
      note: bookmark.note,
      visibility: "private",
      created_at: now,
      updated_at: now,
      saved_at: now,
    },
  };
}
