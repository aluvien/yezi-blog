import { db, now } from "./core";
import { contentTables } from "./knowledge-schema";

type Kind = "note" | "post" | "moment" | "reference";
type Row = Record<string, string | number | null>;
type Snapshot = Record<string, Row[]>;
const related = {
  note: ["note_revisions"],
  post: ["post_short_links", "post_tags", "article_references", "editor_revisions"],
  reference: ["reference_reading", "reference_annotations"],
  moment: [],
} as const;
const activity = ["comments", "content_metrics", "content_interactions"] as const;

export function moveToTrash(type: Kind, id: number) {
  // Called inside the same transaction as the original hard delete.
  const table = contentTables[type];
  const item = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) as Row | undefined;
  if (!item) return;
  const snapshot: Snapshot = { [table]: [item] };
  const collect = (name: string, where: string, ...args: (number | string)[]) => {
    snapshot[name] = db.prepare(`SELECT * FROM ${name} WHERE ${where}`).all(...args) as Row[];
  };
  for (const name of related[type]) collect(name, type === "note" ? "note_id=?" : type === "post" ? "post_id=?" : "reference_id=?", id);
  if (type === "post" || type === "moment") for (const name of activity) collect(name, "target_type=? AND target_id=?", type, id);
  if (type === "post")
    snapshot.attachments = db.prepare("SELECT id,path FROM attachments WHERE post_id=?").all(id) as Row[];
  if (type === "moment")
    snapshot.life_events = db.prepare("SELECT id FROM life_events WHERE source_moment_id=?").all(id) as Row[];
  if (type === "post") collect("reference_relations", "target_type='post' AND target_id=?", id);
  if (type === "reference") collect("reference_relations", "reference_id=?", id);
  collect("topic_items", "type=? AND item_id=?", type, id);
  db.prepare("INSERT INTO content_trash(type,title,payload,deleted_at) VALUES(?,?,?,?)").run(
    type,
    String(item.title || item.content || "无标题").slice(0, 100),
    JSON.stringify(snapshot),
    now(),
  );
}
export function listTrash(page: number) {
  return db
    .prepare("SELECT id,type,title,deleted_at FROM content_trash ORDER BY id DESC LIMIT 21 OFFSET ?")
    .all((page - 1) * 20) as Array<{ id: number; type: Kind; title: string; deleted_at: string }>;
}
export function recoverContent(trashId: number) {
  return db
    .transaction(() => {
      const stored = db.prepare("SELECT type,payload FROM content_trash WHERE id=?").get(trashId) as
        | { type: Kind; payload: string }
        | undefined;
      if (!stored || !Object.hasOwn(related, stored.type)) return false;
      const { type } = stored;
      const data = JSON.parse(stored.payload) as Snapshot;
      const table = contentTables[type];
      const id = data[table][0].id;
      function insert(name: string, row: Row) {
        const keys = Object.keys(row);
        if (!keys.every((k) => /^[a-z_]+$/.test(k))) throw new Error("无法恢复记录");
        db.prepare(`INSERT INTO ${name} (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(
          ...Object.values(row),
        );
      }
      if (type === "reference" && data[table][0].parse_status === "pending") {
        data[table][0].parse_status = "failed";
        data[table][0].parse_error = "已从回收站恢复，请重新解析。";
      }
      if (type === "note") Object.assign(data[table][0], {published_at:null,published_title:"",published_markdown:""});
      insert(table, data[table][0]);
      for (const name of related[type]) for (const row of data[name]) insert(name, row);
      if (type === "post" || type === "moment") for (const name of activity) for (const row of data[name]) insert(name, row);
      if (type === "post")
        for (const row of data.attachments)
          db.prepare("UPDATE attachments SET post_id=? WHERE id=? AND path=? AND post_id IS NULL").run(
            id,
            row.id,
            row.path,
          );
      if (type === "moment")
        for (const row of data.life_events)
          db.prepare(
            "UPDATE life_events SET source_moment_id=? WHERE id=? AND source_type='moment' AND source_moment_id IS NULL",
          ).run(id, row.id);
      for (const row of data.topic_items) {
        if (db.prepare("SELECT 1 FROM topics WHERE id=?").get(row.topic_id)) insert("topic_items", row);
      }
      for (const row of data.reference_relations || []) {
        const target = String(row.target_type);
        if (!Object.hasOwn(contentTables, target)) continue;
        const targetTable = contentTables[target as keyof typeof contentTables];
        if (
          db.prepare(`SELECT 1 FROM ${targetTable} WHERE id=?`).get(row.target_id) &&
          db.prepare("SELECT 1 FROM reference_library WHERE id=?").get(row.reference_id)
        )
          insert("reference_relations", row);
      }
      purgeContent(trashId);
      return true;
    })
    .immediate();
}
export function purgeContent(id: number) {
  return db.prepare("DELETE FROM content_trash WHERE id=?").run(id).changes > 0;
}
