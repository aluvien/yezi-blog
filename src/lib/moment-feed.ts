import { countApprovedCommentsBulk, db, type Moment } from "@/lib/db";
import { getSiteAuthor } from "@/lib/site";

const PAGE_SIZE = 20;

export type MomentFeedPage = {
  items: (Moment & { commentCount: number })[];
  total: number;
  hasNewer: boolean;
  hasOlder: boolean;
};

export type MomentFilter = { year: string; query: string };
type Options = Partial<MomentFilter> & { anchor?: number; older?: number; newer?: number };

export function momentYears(): string[] {
  return db.prepare("SELECT DISTINCT substr(created_at, 1, 4) AS year FROM moments ORDER BY year DESC")
    .pluck().all() as string[];
}

export function momentCommentsEnabled(settings: Record<string, string>): boolean {
  return settings.classic_show_comments !== "0" && settings.classic_show_interactions !== "0";
}

/** Only hydrate one page. A shared #moment-ID can start in the middle of the timeline. */
export function getMomentFeedPage(settings: Record<string, string>, options: Options = {}): MomentFeedPage {
  const { year, anchor, older, newer } = options;
  const query = options.query?.trim().toLowerCase();
  const conditions: string[] = [];
  const values: (string | number)[] = [];
  if (year) {
    conditions.push("substr(created_at, 1, 4) = ?");
    values.push(year);
  }
  if (query && !getSiteAuthor(settings).toLowerCase().includes(query)) {
    // Literal substring matching, including punctuation, single Chinese characters and stored tags.
    conditions.push(`(instr(lower(content), ?) OR instr(lower(location), ?)
      OR instr(strftime('%Y-%m-%d %H:%M', created_at, 'localtime'), ?)
      OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(tags) THEN tags ELSE json_array(tags) END)
        WHERE instr(lower('#' || value), ?)))`);
    values.push(query, query, query, query);
  }
  const where = () => conditions.length ? "WHERE " + conditions.join(" AND ") : "";
  const total = db.prepare(`SELECT count(*) FROM moments ${where()}`).pluck().get(...values) as number;
  const cursor = anchor ?? older ?? newer;
  let offset = 0;
  if (cursor) {
    const time = db.prepare("SELECT created_at FROM moments WHERE id = ?").pluck().get(cursor);
    if (typeof time === "string") {
      // Match the original newest-first ordering, breaking timestamp ties by ascending row id.
      if (anchor) {
        const rank = db.prepare(`SELECT count(*) FROM moments ${where()}
          ${conditions.length ? "AND" : "WHERE"} (created_at, -id) > (?, ?)`)
          .pluck().get(...values, time, -cursor) as number;
        offset = Math.max(0, rank - Math.floor(PAGE_SIZE / 2));
      } else {
        conditions.push(`(created_at, -id) ${newer ? ">" : "<"} (?, ?)`);
        values.push(time, -cursor);
      }
    } else if (!anchor) {
      // A deleted cursor must not restart pagination at the first page.
      throw new RangeError("絮语已删除，请刷新列表");
    }
  }
  const order = newer ? "created_at ASC, id DESC" : "created_at DESC, id ASC";
  const rows = db.prepare(`
    SELECT id, content, images, tags, location, image_crops, image_placement, music_placement, created_at, updated_at
    FROM moments WHERE id IN (
      SELECT id FROM moments ${where()} ORDER BY ${order} LIMIT ? OFFSET ?
    ) ORDER BY ${order}
  `).all(...values, PAGE_SIZE + 1, offset) as Moment[];
  const more = rows.length > PAGE_SIZE;
  if (more) rows.pop();
  if (newer) rows.reverse();
  const counts = momentCommentsEnabled(settings) ? countApprovedCommentsBulk("moment", rows.map(row => row.id)) : null;
  return {
    items: rows.map(row => ({ ...row, commentCount: counts?.get(row.id) ?? 0 })),
    total,
    hasNewer: newer ? more : !!older || offset > 0,
    hasOlder: newer ? true : more,
  };
}
