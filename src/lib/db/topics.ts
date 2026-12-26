import { archiveMatch } from "./archive-search";
import { db } from "./core";
import { contentTables } from "./knowledge-schema";
import { slugify } from "@/lib/slug";

export type TopicType = keyof typeof contentTables;
export type Topic = {
  id: number;
  name: string;
  slug: string;
  visibility: "private" | "public";
  sort_order: number;
  count: number;
};
export const topicLabels = {
  note: "笔记",
  post: "随笔",
  moment: "絮语",
  reference: "收藏",
  github_repository: "GitHub",
  work: "作品",
  life_event: "生活节点",
} as const;
export const isTopicType = (value: string): value is TopicType => Object.hasOwn(contentTables, value);
export type TopicItem = {
  type: TopicType;
  id: number;
  title: string;
  time: string;
  url: string;
  public: number;
  included: number;
  recommendation: string;
};

export function listTopics(): Topic[] {
  return db
    .prepare(
      `SELECT t.*, (SELECT count(*) FROM topic_items WHERE topic_id=t.id) AS count
    FROM topics t ORDER BY sort_order, id DESC`,
    )
    .all() as Topic[];
}
export function publicTopics() {
  return db.prepare("SELECT name,slug FROM topics WHERE visibility='public' ORDER BY sort_order,id DESC").all() as Pick<
    Topic,
    "name" | "slug"
  >[];
}
export function topicIdsFor(type: TopicType, id: number): number[] {
  return db.prepare("SELECT topic_id FROM topic_items WHERE type=? AND item_id=?").pluck().all(type, id) as number[];
}
export function setItemTopics(type: TopicType, id: number, ids: number[]): void {
  db.transaction(() => {
    if (!isTopicType(type) || !db.prepare(`SELECT 1 FROM ${contentTables[type]} WHERE id=?`).get(id))
      throw new Error("内容已移除");
    db.prepare("DELETE FROM topic_items WHERE type=? AND item_id=?").run(type, id);
    const add = db.prepare("INSERT INTO topic_items(topic_id,type,item_id) VALUES(?,?,?)");
    for (const topic of new Set(ids)) add.run(topic, type, id);
  })();
}
export function saveTopic(name: string, visibility: Topic["visibility"], order: number, id?: number) {
  name = name.trim().replace(/\s+/g, " ").slice(0, 50);
  if (!name || !Number.isSafeInteger(order)) throw new Error("请填写有效名称和顺序");
  if (id) {
    db.prepare("UPDATE topics SET name=?,visibility=?,sort_order=? WHERE id=?").run(name, visibility, order, id);
    return id;
  }
  const base = slugify(name) || "topic";
  let slug = base;
  const exists = db.prepare("SELECT 1 FROM topics WHERE slug=?");
  for (let i = 2; exists.get(slug); i++) slug = base + "-" + i;
  return Number(
    db.prepare("INSERT INTO topics(name,slug,visibility,sort_order) VALUES(?,?,?,?)").run(name, slug, visibility, order)
      .lastInsertRowid,
  );
}
export function removeTopic(id: number, mergeInto?: number) {
  db.transaction(() => {
    if (mergeInto !== undefined) {
      if (id === mergeInto || !db.prepare("SELECT 1 FROM topics WHERE id=?").get(mergeInto))
        throw new Error("合并目标无效");
      db.prepare("INSERT OR IGNORE INTO topic_items SELECT ?,type,item_id FROM topic_items WHERE topic_id=?").run(
        mergeInto,
        id,
      );
    }
    db.prepare("DELETE FROM topics WHERE id=?").run(id);
  })();
}

const columns = {
  note: ["title", "updated_at", "(SELECT uuid FROM knowledge_items WHERE type='note' AND item_id=c.id)", "published_at IS NOT NULL", "markdown,tags"],
  post: ["title", "created_at", "slug", "status='published'", "content,category,tags"],
  moment: ["substr(content,1,100)", "created_at", "''", "1", "content,tags,location"],
  reference: [
    "title",
    "coalesce(saved_at,created_at)",
    "url",
    "visibility='public'",
    "source_name,author,category,tags,note,summary,description,recommendation,url",
  ],
  life_event: [
    "title",
    "occurred_at",
    "CAST(1+(SELECT count(*) FROM life_events l WHERE (l.occurred_at,l.id)>(c.occurred_at,c.id))/12 AS TEXT)",
    "1",
    "content,location,tags",
  ],
  work: ["title", "created_at", "coalesce(link,'')", "1", "description"],
  github_repository: [
    "coalesce(nullif(custom_title,''),full_name)",
    "registered_at",
    "repo_url",
    "visibility='public'",
    "full_name,description,custom_description,tags,topics",
  ],
} as const;

type Query = { topic?: number; type?: string; keyword?: string; page?: number; limit?: number; membersOnly?: boolean };
// Bind the topic in each branch so SQLite can use the composite membership index before reading content.
function queryParts(options: Query, publicSlug?: string) {
  const params: (number | string)[] = [];
  const keyword = options.keyword?.trim().slice(0, 120);
  const parts = (Object.keys(columns) as TopicType[])
    .filter((type) => !options.type || type === options.type)
    .map((type) => {
      const [rawTitle, rawTime, url, published, fields] = columns[type];
      const snapshot = publicSlug !== undefined && type === "note";
      const title = snapshot ? "published_title" : rawTitle;
      const time = snapshot ? "published_at" : rawTime;
      let join = "";
      if (publicSlug !== undefined) {
        join = `JOIN topic_items i ON i.type='${type}' AND i.item_id=c.id AND i.topic_id=(SELECT id FROM topics WHERE slug=? AND visibility='public')`;
        params.push(publicSlug);
      } else if (options.topic) {
        join = `${options.membersOnly ? "" : "LEFT "}JOIN topic_items i ON i.type='${type}' AND i.item_id=c.id AND i.topic_id=?`;
        params.push(options.topic);
      }
      let where = publicSlug === undefined ? "1" : published;
      if (keyword) {
        const text = [title, ...fields.split(",")].map((f) => "coalesce(" + f + ",'')").join("||char(10)||");
        where += ` AND (instr(lower(${text}),lower(?))`;
        params.push(keyword);
        if (type === "reference" && publicSlug === undefined) {
          const archive = archiveMatch("c", keyword);
          where += " OR " + archive.sql;
          params.push(...archive.params);
        }
        where += ")";
      }
      return `SELECT '${type}' AS type,c.id,${title} AS title,${time} AS time,${url} AS url,(${published}) AS public,
      ${join ? "i.topic_id IS NOT NULL" : "0"} AS included,${type === "reference" ? "recommendation" : "''"} AS recommendation
      FROM ${contentTables[type]} c ${join} WHERE ${where}`;
    });
  return { sql: parts.join(" UNION ALL "), params };
}

export function browseLibrary(options: Query) {
  const { sql, params } = queryParts(options);
  if (!sql) return { items: [], hasMore: false };
  const limit = Math.min(50, Math.max(1, options.limit || 20));
  const rows = db
    .prepare(`${sql} ORDER BY time DESC,type,id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit + 1, Math.max(0, (options.page || 1) - 1) * limit) as TopicItem[];
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}
export function browsePublicTopic(slug: string, type: string, page: number, limit: number) {
  const { sql, params } = queryParts({}, slug);
  const grouped = db.prepare(`SELECT type,count(*) AS n FROM (${sql}) GROUP BY type`).all(...params) as Array<{
    type: TopicType;
    n: number;
  }>;
  const counts = Object.fromEntries(grouped.map((row) => [row.type, row.n])) as Partial<Record<TopicType, number>>;
  const total = grouped.reduce((n, row) => n + row.n, 0);
  const filtered = queryParts({ type }, slug);
  const items = filtered.sql
    ? (db
        .prepare(`${filtered.sql} ORDER BY time DESC,type,id DESC LIMIT ? OFFSET ?`)
        .all(...filtered.params, limit, (page - 1) * limit) as TopicItem[])
    : [];
  return { counts, total, items };
}
