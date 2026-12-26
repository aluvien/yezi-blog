import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { sources } from "@/lib/knowledge/queries-sources";
import { topicLabels, type TopicType } from "@/lib/db/topics";
import LinkPicker from "./LinkPicker";
import styles from "./Connections.module.css";

export default async function Connections({ uuid }: { uuid: string }) {
  await requireAdmin();
  const links = db
    .prepare(
      `SELECT k.uuid,k.type,k.item_id,l.from_uuid=? AS outgoing
    FROM knowledge_links l JOIN knowledge_items k ON k.uuid=CASE WHEN l.from_uuid=? THEN l.to_uuid ELSE l.from_uuid END
    WHERE (l.from_uuid=? OR l.to_uuid=?) AND k.deleted_at IS NULL ORDER BY k.updated_at DESC`,
    )
    .all(uuid, uuid, uuid, uuid) as { uuid: string; type: TopicType; item_id: number; outgoing: number }[];
  const rows = links.map((row) => {
    const s = sources[row.type];
    const title = db.prepare(`SELECT ${s.title} FROM ${s.table} c WHERE id=?`).pluck().get(row.item_id);
    return { ...row, title: String(title || "无标题") };
  });
  return (
    <section className={styles.links} aria-label="相关内容">
      <div className={styles.top}>
        <strong>相关内容{rows.length ? ` · ${rows.length}` : ""}</strong>
        <LinkPicker uuid={uuid} />
      </div>
      {rows.map((row) => (
        <div className={styles.row} key={row.uuid + row.outgoing}>
          <span>
            {row.outgoing ? "关联" : "引用此条"} · {topicLabels[row.type]}
          </span>
          <Link href={`/admin/knowledge?item=${row.uuid}`}>{row.title}</Link>
          <LinkPicker uuid={row.outgoing ? uuid : row.uuid} remove={row.outgoing ? row.uuid : uuid} />
        </div>
      ))}
    </section>
  );
}
