import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { isTopicType, listTopics, topicIdsFor, topicLabels } from "@/lib/db/topics";
import { queryKnowledge, queryKnowledgeItem } from "@/lib/knowledge/queries";
import type { KnowledgeItem } from "@/lib/knowledge/types";
import Reader from "./Reader";
import ReaderExcerpts from "./ReaderExcerpts";
import Connections from "./Connections";
import WorkspaceList from "./WorkspaceList";
import { workspaceUrl, type Filters } from "./WorkspaceParams";
import styles from "./Workspace.module.css";

type Props = { params: Record<string, string | string[] | undefined> };
const tabs = ["inbox", "recent", "starred", "unread", "all", "topics", "excerpts", "archived"];
const positive = (raw: string) => (Number.isSafeInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : 0);

function ItemSummary({ item }: { item: KnowledgeItem }) {
  const editPath = {
    post: `/admin/posts/${item.id}/edit`,
    moment: `/admin/moments/${item.id}/edit`,
    github_repository: "/admin/life/github",
    work: `/admin/works/${item.id}/edit`,
    life_event: `/admin/life/milestones/${item.id}/edit`,
    note: "",
    reference: "",
  }[item.type];
  return (
    <article className={styles.entryDetail}>
      <div className={styles.meta}>
        {topicLabels[item.type]} · {item.public ? "公开" : "私密"}
      </div>
      <h2>{item.title || "无标题"}</h2>
      {item.source && <p className={styles.source}>{item.source}</p>}
      {item.excerpt && <p>{item.excerpt}</p>}
      {!!item.tags.length && <p className={styles.meta}>{item.tags.map((tag) => "#" + tag).join(" · ")}</p>}
      <div className={styles.actions}>
        {editPath && (
          <a className={styles.button} href={editPath}>
            前往编辑
          </a>
        )}
        {/^https?:\/\//i.test(item.url) && (
          <a href={item.url} className={styles.button} target="_blank" rel="noopener noreferrer">
            访问来源 ↗
          </a>
        )}
      </div>
    </article>
  );
}

export default async function Workspace({ params }: Props) {
  await requireAdmin();
  const value = (key: string) => (typeof params[key] === "string" ? params[key].trim() : "");
  const tab = value("tab");
  const kind = value("kind");
  const filters: Filters = {
    tab: tabs.includes(tab) ? tab : "inbox",
    page: Math.min(10000, positive(value("page")) || 1),
    kind: isTopicType(kind) ? kind : "",
    q: value("q").slice(0, 120),
    tag: value("tag").slice(0, 80),
    topic: positive(value("topic")),
  };
  const topics = listTopics();
  const special = filters.tab === "topics" || filters.tab === "excerpts";
  const result = special
    ? { items: [], total: 0, hasMore: false }
    : queryKnowledge({
        view: filters.tab,
        type: filters.kind,
        topic: filters.topic,
        q: filters.q,
        tag: filters.tag,
        page: filters.page,
        limit: 20,
      });
  const inbox = db
    .prepare("SELECT count(*) FROM knowledge_items WHERE inbox=1 AND archived=0 AND deleted_at IS NULL")
    .pluck()
    .get() as number;
  const ref = positive(value("ref"));
  const uuid =
    value("item").slice(0, 80) ||
    (ref
      ? (db
          .prepare("SELECT uuid FROM knowledge_items WHERE type='reference' AND item_id=? AND deleted_at IS NULL")
          .pluck()
          .get(ref) as string | undefined)
      : undefined);
  const selected = uuid ? queryKnowledgeItem(uuid) : undefined;
  const creating = !uuid && !ref && value("new") === "note";
  const missing = !!(uuid || ref) && !selected;
  const attached = selected && selected.type !== "reference" ? topicIdsFor(selected.type, selected.id) : [];
  return (
    <WorkspaceList
      filters={filters}
      items={result.items}
      counts={{ inbox }}
      topics={topics}
      kinds={topicLabels}
      total={result.total}
      hasMore={result.hasMore}
      selected={selected}
      missing={missing}
      creating={creating}
      attached={attached}
    >
      {selected?.type === "reference" && (
        <Reader
          key={selected.uuid}
          referenceId={selected.id}
          annotationId={positive(value("annotation")) || undefined}
          returnHref={workspaceUrl(filters)}
        />
      )}
      {selected && selected.type !== "reference" && selected.type !== "note" && <ItemSummary item={selected} />}
      {selected && <Connections key={`links-${selected.uuid}`} uuid={selected.uuid} />}
      {filters.tab === "excerpts" && !selected && !creating && !missing && (
        <ReaderExcerpts query={filters.q} page={filters.page} />
      )}
    </WorkspaceList>
  );
}
