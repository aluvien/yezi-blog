import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { getProjectRoot } from "@/lib/uploads";
import { isKnowledgeMediaId } from "./media";
import { sha256, MAX_MANIFEST, MAX_ITEMS, type RecordData } from "./transfer-format";
import { emptyBundle, stageFile, type Bundle, type TransferEntry } from "./transfer-package";

export const content = {
  note: ["notes", "title markdown doc tags version created_at updated_at published_title published_markdown published_at"],
  reference: [
    "reference_library",
    "url canonical_url title source_name author published_at cover description summary key_points category tags note status favorite saved_at last_checked_at created_at updated_at visibility recommendation parse_status parse_error",
  ],
  post: ["posts", "title slug content cover category tags status created_at updated_at"],
  moment: ["moments", "content images tags location created_at updated_at image_crops image_placement music_placement"],
  work: ["works", "title description cover link sort_order created_at"],
  life_event: [
    "life_events",
    "title content occurred_at date_precision cover images tags location source_type created_at updated_at",
  ],
  github_repository: [
    "github_repositories",
    "full_name repo_url description homepage primary_language topics custom_title custom_description cover tags visibility registered_at updated_at",
  ],
} as const;
export const stateFields = "starred inbox archived in_life featured_order version updated_at";
export const historyFields = "version title markdown doc tags saved_at";
export const readingFields = "content_hash progress updated_at";
export const annotationFields = "content_hash start_offset quote note created_at";
export const archiveFields =
  "canonical_url url title source_name author published_at reader_html reader_markdown reader_text summary key_points ai_cleaned_at raw_path content_hash cache_report captured_at updated_at";
export const topicFields = "name slug visibility sort_order";
export type ContentType = keyof typeof content;

export function dataFor(db: Database.Database, type: ContentType, id: number) {
  const [table, fields] = content[type];
  return db.prepare(`SELECT ${fields.split(" ").join(",")} FROM ${table} WHERE id=?`).get(id) as RecordData;
}

function readDetails(db: Database.Database, item: TransferEntry, id: number) {
  if (item.type === "note") {
    item.history = db
      .prepare(`SELECT ${historyFields.split(" ").join(",")} FROM note_revisions WHERE note_id=? ORDER BY version`)
      .all(id) as RecordData[];
  }
  if (item.type === "reference") {
    item.reading = db
      .prepare(`SELECT ${readingFields.split(" ").join(",")} FROM reference_reading WHERE reference_id=?`)
      .get(id) as RecordData | undefined;
    item.annotations = db
      .prepare(
        `SELECT ${annotationFields.split(" ").join(",")} FROM reference_annotations WHERE reference_id=? ORDER BY id`,
      )
      .all(id) as RecordData[];
    item.archive = db
      .prepare(
        `SELECT ${archiveFields.split(" ").join(",")} FROM article_reference_archives WHERE canonical_url=? OR url=? ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(item.data.canonical_url, item.data.url) as RecordData | undefined;
    if (item.data.parse_status === "pending") {
      item.data.parse_status = "failed";
      item.data.parse_error = "请重新解析导入的收藏。";
    }
  }
}

function addAssets(db: Database.Database, directory: string, bundle: Bundle, item: TransferEntry) {
  const root = path.join(getProjectRoot(), "data");
  const media = new Set<string>();
  function add(name: string, mime?: string) {
    const source = path.resolve(root, name);
    if (!source.startsWith(root + path.sep) || !fs.existsSync(source))
      throw new Error("知识库缺少引用的附件，请先检查文件。");
    stageFile(directory, bundle, name, source, mime);
    media.add(name);
  }
  for (const data of [item.data, ...(item.history ?? [])]) {
    for (const value of Object.values(data)) {
      if (typeof value !== "string") continue;
      for (const match of value.matchAll(/\/api\/admin\/knowledge\/transfer\?asset=([a-f0-9]{64})/g)) {
        add("knowledge-files/" + match[1], "application/octet-stream");
      }
      for (const match of value.matchAll(/\/api\/knowledge\/media\/([a-f0-9-]{36})/g)) {
        if (!isKnowledgeMediaId(match[1])) continue;
        const row = db.prepare("SELECT mime FROM knowledge_media WHERE uuid=?").get(match[1]) as
          | { mime: string }
          | undefined;
        if (!row) throw new Error("笔记图片缺少媒体记录。");
        add("knowledge-media/" + match[1], row.mime);
      }
      for (const match of value.matchAll(/(?:^|[\s("'\[])\/uploads\/([^\s<>"'\x60\\)\]}?#]+)/g)) {
        const name = decodeURIComponent(match[1]);
        if (!name || name.split("/").some((part) => part === "." || part === "..")) continue;
        const row = db.prepare("SELECT mime_type FROM attachments WHERE path=?").get("/uploads/" + name) as
          | { mime_type: string }
          | undefined;
        if (row) add("uploads/" + name, row.mime_type);
      }
    }
  }
  if (item.type === "post") {
    const id = db.prepare("SELECT item_id FROM knowledge_items WHERE uuid=?").pluck().get(item.uuid);
    const attachments = db.prepare("SELECT path,mime_type FROM attachments WHERE post_id=?").all(id) as {
      path: string;
      mime_type: string;
    }[];
    for (const row of attachments) if (row.path.startsWith("/uploads/")) add(row.path.slice(1), row.mime_type);
  }
  if (item.archive) {
    const key = sha256(String(item.archive.canonical_url));
    if (item.archive.raw_path === "data/reference-archives/" + key + ".html.gz")
      add("reference-archives/" + key + ".html.gz");
    const images = new Set<string>();
    for (const field of [item.archive.reader_html, item.archive.reader_markdown]) {
      for (const match of String(field).matchAll(
        /\/archive-image\/([a-f0-9]{64})\/([a-f0-9]{64}\.(?:png|jpe?g|webp|gif|avif|svg))/g,
      )) {
        if (match[1] === key) images.add(match[2]);
      }
    }
    for (const name of images) add("ref/" + key + "/" + name);
  }
  if (media.size) item.media = [...media];
}

export function collectPackage(db: Database.Database, directory: string) {
  const bundle = emptyBundle();
  return db.transaction(() => {
    let bytes = 0;
    const rows = db.prepare(
      `SELECT uuid,type,item_id,${stateFields.split(" ").join(",")} FROM knowledge_items WHERE deleted_at IS NULL ORDER BY uuid`,
    );
    for (const row of rows.iterate() as Iterable<RecordData>) {
      const { uuid, type, item_id, ...state } = row;
      if (typeof type !== "string" || !Object.hasOwn(content, type)) continue;
      const data = dataFor(db, type as ContentType, Number(item_id));
      if (!data) continue;
      const item: TransferEntry = { uuid: String(uuid), type, state, data };
      readDetails(db, item, Number(item_id));
      addAssets(db, directory, bundle, item);
      bytes += Buffer.byteLength(JSON.stringify(item));
      if (bytes > MAX_MANIFEST || bundle.items.length >= MAX_ITEMS) throw new Error("知识条目超过单次导出上限。");
      bundle.items.push(item);
    }
    bundle.topics = db
      .prepare(`SELECT ${topicFields.split(" ").join(",")} FROM topics ORDER BY sort_order,id`)
      .all() as RecordData[];
    bundle.members = db
      .prepare(
        `SELECT t.slug AS topic,k.uuid FROM topic_items i JOIN topics t ON t.id=i.topic_id
      JOIN knowledge_items k ON k.type=i.type AND k.item_id=i.item_id WHERE k.deleted_at IS NULL`,
      )
      .all() as Bundle["members"];
    bundle.links = db
      .prepare(
        `SELECT l.from_uuid AS "from",l.to_uuid AS "to" FROM knowledge_links l
      JOIN knowledge_items f ON f.uuid=l.from_uuid AND f.deleted_at IS NULL JOIN knowledge_items t ON t.uuid=l.to_uuid AND t.deleted_at IS NULL`,
      )
      .all() as Bundle["links"];
    const related = db
      .prepare(
        `SELECT f.uuid AS "from",t.uuid AS "to",r.context FROM reference_relations r
      JOIN knowledge_items f ON f.type='reference' AND f.item_id=r.reference_id AND f.deleted_at IS NULL
      JOIN knowledge_items t ON t.type=r.target_type AND t.item_id=r.target_id AND t.deleted_at IS NULL`,
      )
      .all() as Bundle["links"];
    bundle.links.push(...related);
    const citations = db
      .prepare(
        `SELECT DISTINCT f.uuid AS "from", t.uuid AS "to" FROM article_references a
      JOIN reference_library r ON a.canonical_url=r.canonical_url OR a.url=r.url
      JOIN knowledge_items f ON f.type='post' AND f.item_id=a.post_id AND f.deleted_at IS NULL
      JOIN knowledge_items t ON t.type='reference' AND t.item_id=r.id AND t.deleted_at IS NULL`,
      )
      .all() as Bundle["links"];
    bundle.links.push(...citations);
    return bundle;
  })();
}
