import { db } from "@/lib/db/core";
import { parsePostTags } from "@/lib/post-tags";
import { sources } from "./queries-sources";
import type { KnowledgeItem, KnowledgeResult } from "./types";

type Query = { type?: string; q?: string; page?: number; limit?: number };
type PrivateQuery = Query & { view?: string; topic?: number; tag?: string };
type PublicQuery = Query & { topic?: string };
type Kind = keyof typeof sources;
type Row = Omit<KnowledgeItem, "tags"> & { tags: string };
const kinds = Object.keys(sources) as Kind[];
const membership = `FROM topic_items m JOIN topics t ON t.id=m.topic_id
  WHERE m.type=k.type AND m.item_id=k.item_id`;

function condition(kind: Kind, published: boolean, indexed: boolean) {
  const source = sources[kind];
  const fields: string[] = [source.title, source.tags, source.body, ...source.details];
  if (kind === "note" && published) fields.splice(0, fields.length, "c.published_title", "c.published_markdown");
  if (kind === "reference" && !published) fields.push("c.note");
  const matches = (field: string) => `instr(lower(${field}),lower(@q))>0`;
  const parts =
    indexed && "fts" in source && (!published || kind === "post" || kind === "moment")
      ? [`c.id IN (SELECT rowid FROM ${source.fts} WHERE ${source.fts} MATCH @phrase)`]
      : [...new Set(fields)].map(matches);
  if (kind === "moment" && indexed) parts.push(matches("c.location"), matches("c.tags"));
  if (kind === "reference" && !published) {
    const annotation = indexed
      ? "id IN (SELECT rowid FROM knowledge_fts_reference_annotations WHERE knowledge_fts_reference_annotations MATCH @phrase)"
      : matches("quote") + " OR " + matches("note");
    parts.push(`c.id IN (SELECT reference_id FROM reference_annotations WHERE ${annotation})`);
    const archive = indexed
      ? "a.rowid IN (SELECT rowid FROM archive_search WHERE archive_search MATCH @phrase)"
      : matches("a.reader_text");
    parts.push(`c.id IN (SELECT r.id FROM article_reference_archives a JOIN reference_library r
      ON r.canonical_url=a.canonical_url OR r.url=a.url WHERE ${archive})`);
  }
  const topic = `EXISTS(SELECT 1 ${membership} AND ${published ? "t.visibility='public' AND " : ""}${matches("t.name")})`;
  parts.push(topic);
  return { where: "(" + parts.join(" OR ") + ")", topic };
}

function select(kind: Kind, published: boolean, opts: PrivateQuery | PublicQuery, q: string, featuredOnly = false) {
  const source = sources[kind];
  const note = published && kind === "note";
  const title = note ? "c.published_title" : source.title;
  const body = note ? "c.published_markdown" : source.body;
  const tags = note ? "'[]'" : source.tags;
  const updateTime = published ? source.updated : "max(k.updated_at," + source.updated + ")";
  const read = !published && kind === "reference";
  const time = note ? "c.published_at" : source.time;
  const selected = `EXISTS(SELECT 1 ${membership} AND t.visibility='public')`;
  const where = ["k.deleted_at IS NULL"];
  if (published) {
    where.push(source.visible);
    if (featuredOnly) where.push("k.featured_order BETWEEN 1 AND 3");
    else if (opts.topic) where.push(`EXISTS(SELECT 1 ${membership} AND t.visibility='public' AND t.slug=@topic)`);
    else if (kind === "post" || kind === "moment") where.push(`(k.in_life=1 OR ${selected})`);
  } else {
    const { view, tag } = opts as PrivateQuery;
    if (opts.topic) where.push(`EXISTS(SELECT 1 ${membership} AND t.id=@topic)`);
    if (tag) where.push(`EXISTS(SELECT 1 FROM json_each(${tags}) WHERE lower(value)=lower(@tag))`);
    if (view === "archived") where.push("k.archived=1");
    else if (view && view !== "all") where.push("k.archived=0");
    if (view === "inbox") where.push("k.inbox=1");
    if (view === "starred") where.push("k.starred=1");
    if (view === "unread") where.push(read ? "c.status<>'read'" : "0");
  }
  let rank = "0";
  if (q) {
    const search = condition(kind, published, [...q].length >= 3);
    where.push(search.where);
    rank = `CASE WHEN lower(${title})=lower(@q) THEN 0 WHEN instr(lower(${title}),lower(@q))>0 THEN 1
      WHEN ${search.topic} OR instr(lower(${tags}),lower(@q))>0 THEN 2 ELSE 3 END`;
  }
  const excerpt = q ? `substr(${body},max(1,instr(lower(${body}),lower(@q))-32),140)` : `substr(${body},1,140)`;
  const recent = read ? `max(${updateTime},coalesce(rr.updated_at,''))` : updateTime;
  return `SELECT k.type, c.id, k.uuid, ${title} AS title, ${time} AS time, ${source.url} AS url,
    (${source.visible}) AS public, ${published ? "0" : "k.in_life"} AS included,
    ${kind === "reference" ? "c.recommendation" : "''"} AS recommendation,
    ${source.source} AS source, ${excerpt} AS excerpt, ${tags} AS tags,
    ${published ? "0 AS starred,0 AS inbox,0 AS archived" : "k.starred,k.inbox,k.archived"},
    ${read ? "coalesce(rr.progress,0)" : "0"} AS progress, ${read ? "c.status='read'" : "0"} AS read, ${rank} AS rank,
    ${published ? time : recent} AS sort_time, k.featured_order
    FROM ${source.table} c JOIN knowledge_items k ON k.type='${kind}' AND k.item_id=c.id
    ${read ? "LEFT JOIN reference_reading rr ON rr.reference_id=c.id" : ""}
    WHERE ${where.join(" AND ")}`;
}

/** Only fetch loose matches for the current page, never the entire archived text. */
function referenceExcerpt(id: number, q: string): string | undefined {
  const hits = db
    .prepare(
      `
    WITH texts(text, priority) AS (
      SELECT note, 1 FROM reference_library WHERE id=@id
      UNION ALL SELECT quote, 2 FROM reference_annotations WHERE reference_id=@id
      UNION ALL SELECT note, 3 FROM reference_annotations WHERE reference_id=@id
      UNION ALL SELECT reader_text, 4 FROM article_reference_archives a
        JOIN reference_library r ON (r.canonical_url=a.canonical_url OR r.url=a.url) WHERE r.id=@id
    )
    SELECT substr(text,max(1,instr(lower(text),lower(@q))-32),140) FROM texts
    WHERE instr(lower(text),lower(@q))>0 ORDER BY priority LIMIT 1
  `,
    )
    .pluck()
    .get({ id, q });
  return typeof hits === "string" ? hits : undefined;
}

function lifeEventPage(id: number): string {
  return String(
    db
      .prepare(
        `SELECT 1+count(*)/12 FROM life_events
    WHERE (occurred_at,id)>(SELECT occurred_at,id FROM life_events WHERE id=?)`,
      )
      .pluck()
      .get(id),
  );
}

function asItem(
  {
    type,
    id,
    uuid,
    title,
    time,
    url,
    public: visible,
    included,
    recommendation,
    source,
    excerpt,
    tags,
    starred,
    inbox,
    archived,
    progress,
    read,
  }: Row,
  published: boolean,
  q: string,
): KnowledgeItem {
  if (published && type === "life_event") url = lifeEventPage(id);
  if (!published && type === "reference" && q && ![title, excerpt].some((s) => s.toLowerCase().includes(q.toLowerCase())))
    excerpt = referenceExcerpt(id, q) ?? excerpt;
  return {
    type,
    id,
    uuid,
    title: title.split("\n", 1)[0],
    time,
    url,
    public: visible,
    included,
    recommendation,
    source,
    excerpt,
    tags: parsePostTags(tags),
    starred,
    inbox,
    archived,
    progress,
    read,
  };
}

function query(opts: PrivateQuery | PublicQuery, published: boolean): KnowledgeResult {
  const q = [...(opts.q || "").trim().replaceAll("\0", "")].slice(0, 120).join("");
  const type = opts.type === "all" ? "" : opts.type || "";
  const limit = Math.max(1, Math.min(50, Math.trunc(opts.limit || (published ? 12 : 20))));
  const page = Math.max(1, Math.min(10000, Math.trunc(opts.page || 1)));
  const params = {
    q,
    phrase: '"' + q.replaceAll('"', '""') + '"',
    topic: opts.topic || "",
    tag: (opts as PrivateQuery).tag || "",
    type,
    limit,
    offset: (page - 1) * limit,
  };
  const sql = kinds.map((kind) => select(kind, published, opts, q)).join(" UNION ALL ");
  const totals = db.prepare(`SELECT type,count(*) AS n FROM (${sql}) GROUP BY type`).all(params) as Array<{
    type: Kind;
    n: number;
  }>;
  const counts: Record<string, number> = Object.fromEntries(totals.map(({ type, n }) => [type, n]));
  const total = type ? counts[type] || 0 : totals.reduce((sum, row) => sum + row.n, 0);
  const convert = (rows: Row[]) => rows.map((row) => asItem(row, published, q));
  const items =
    total > params.offset
      ? convert(
          db
            .prepare(
              `SELECT * FROM (${sql}) WHERE (@type='' OR type=@type)
    ORDER BY rank,sort_time DESC,type,id DESC LIMIT @limit OFFSET @offset`,
            )
            .all(params) as Row[],
        )
      : [];
  const featured =
    published && !opts.topic && !q && !type && page === 1
      ? convert(
          db
            .prepare(
              `SELECT * FROM (${kinds.map((kind) => select(kind, true, {}, "", true)).join(" UNION ALL ")})
      ORDER BY featured_order, type, id LIMIT 3`,
            )
            .all(params) as Row[],
        )
      : [];
  return { items, counts, total, featured, hasMore: params.offset + items.length < total };
}

/** The caller must authenticate before requesting private results. */
export function queryKnowledge(options: PrivateQuery = {}) {
  return query(options, false);
}

/** A linked entry can be outside the current page, archived or already organized. */
export function queryKnowledgeItem(uuid: string): KnowledgeItem | undefined {
  const kind = db.prepare("SELECT type FROM knowledge_items WHERE uuid=? AND deleted_at IS NULL").pluck().get(uuid);
  if (typeof kind !== "string" || !Object.hasOwn(sources, kind)) return;
  const row = db.prepare(select(kind as Kind, false, {}, "") + " AND k.uuid=?").get(uuid) as Row | undefined;
  return row ? asItem(row, false, "") : undefined;
}

export function queryPublicLife(options: PublicQuery = {}) {
  return query(options, true);
}
