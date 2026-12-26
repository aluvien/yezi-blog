import Link from "next/link";
import { LIFE_TAB_LABELS, type LifeTab } from "@/lib/life";
import PublicLifeSearch from "./PublicLifeSearch";
import styles from "./PublicLifeView.module.css";

export type PublicLifeItem = {
  type: string;
  id: number | string;
  title: string;
  time: string;
  url: string;
  recommendation?: string;
  source?: string;
};
export type PublicLifeTopic = { name: string; slug: string };
export type PublicLifeViewProps = {
  topics: PublicLifeTopic[];
  featured: PublicLifeItem[];
  items: PublicLifeItem[];
  topic: string;
  type: LifeTab;
  query: string;
  page: number;
  total: number;
  limit: number;
  counts?: Record<string, number>;
  details?: React.ReactNode;
};

const tabs: LifeTab[] = ["all", "references", "github", "works", "milestones"];
const kind: Record<string, string> = {
  reference: "收藏引用",
  note: "笔记",
  post: "随笔",
  moment: "絮语",
  github_repository: "GitHub",
  work: "作品",
  life_event: "生活节点",
};

function href(topic: string, type: string, query: string, page = 1) {
  const params = new URLSearchParams();
  if (topic) params.set("topic", topic);
  if (type !== "all") params.set("type", type);
  if (query) params.set("q", query);
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return search ? `/life?${search}` : "/life";
}

function ItemTitle({ item }: { item: PublicLifeItem }) {
  const isExternal = /^https?:\/\//i.test(item.url);
  const isInternal = /^\/(?!\/)/.test(item.url);
  const title = item.title || "无标题";
  if (isExternal)
    return (
      <a href={item.url} target="_blank" rel="noopener noreferrer">
        {title}
        <span aria-hidden="true"> ↗</span>
      </a>
    );
  if (isInternal) return <Link href={item.url}>{title}</Link>;
  return <>{title}</>;
}

export default function PublicLifeView({
  topics,
  featured,
  items,
  topic,
  type,
  query,
  page,
  total,
  limit,
  counts,
  details,
}: PublicLifeViewProps) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const filtered = Boolean(topic || query || type !== "all");
  return (
    <div className="classic-life-page">
      <div className="page-header page-header--with-search reader-exit-anchor">
        <div className="page-heading">
          <div className="page-title-row"><h1 className="page-title">小记</h1></div>
          <span className="page-subtitle">不曾虚度的光</span>
        </div>
        <div className="page-actions">
          <PublicLifeSearch key={href(topic, type, query)} query={query} topic={topic} type={type} />
        </div>
      </div>
      <div className="intro prose classic-life-intro">
        <p>
          时间流经我们，如同风穿过回廊。
          <br />
          为值得记下的片刻，留一份文字备份。
        </p>
      </div>
      {!filtered && page === 1 && featured.length > 0 && (
        <section className={styles.featured} aria-labelledby="life-featured-title">
          <h2 id="life-featured-title">精选</h2>
          <ul>
            {featured.slice(0, 3).map((item) => (
              <li key={`${item.type}-${item.id}`}>
                <span>{kind[item.type] || "小记"}</span>
                <ItemTitle item={item} />
                {item.recommendation && <p>{item.recommendation}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {topics.length > 0 && (
        <nav className={styles.topics} aria-label="按主题筛选">
          <span>主题</span>
          <Link href={href("", type, query)} aria-current={!topic ? "page" : undefined}>
            全部
          </Link>
          {topics.map((item) => (
            <Link
              key={item.slug}
              href={href(item.slug, type, query)}
              aria-current={item.slug === topic ? "page" : undefined}
            >
              {item.name}
            </Link>
          ))}
        </nav>
      )}
      <nav className={`life-tabs life-tabs--classic ${styles.types}`} aria-label="小记分类">
        <ul>
          {tabs.map((key) => (
            <li key={key}>
              <Link
                href={href(topic, key, query)}
                aria-current={type === key ? "page" : undefined}
                className={type === key ? "is-active" : ""}
              >
                {LIFE_TAB_LABELS[key]}
                {counts && typeof counts[key] === "number" && <span className="life-tabs__count"> {counts[key]}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {filtered && (
        <div className={styles.resultHeader}>
          <span>{query && `“${query}” · `}共 {total} 条结果</span>
          <Link href="/life">清除筛选</Link>
        </div>
      )}
      {details || (
        <div className="memo-content prose classic-life-content classic-life-content--flat">
          {items.length === 0 ? (
            <p className="classic-life-empty">{filtered ? "没有找到符合条件的内容。" : "还没有可留存的记录。"}</p>
          ) : (
            <div className={`classic-life-timeline ${styles.timeline}`} aria-label="小记时间轴">
              {items.map((item) => (
                <article
                  className="classic-life-timeline__item"
                  id={`life-${item.type.replace(/_/g, "-")}-${item.id}`}
                  key={`${item.type}-${item.id}`}
                >
                  <time className="classic-life-timeline__date" dateTime={item.time}>
                    {item.time.slice(0, 10)}
                  </time>
                  <div className="classic-life-timeline__content">
                    <h3>
                      <span className="classic-life-timeline__kind">{kind[item.type] || "小记"}</span>
                      <span className="classic-life-timeline__separator" aria-hidden="true">
                        ·
                      </span>
                      <span className={styles.title}><ItemTitle item={item} /></span>
                    </h3>
                    {item.recommendation && <p className={styles.note}>{item.recommendation}</p>}
                  </div>
                  {item.source && <small className={styles.source} title={item.source}>{item.source}</small>}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
      {totalPages > 1 && (
        <nav className="classic-life-pager" aria-label="小记分页">
          {page > 1 ? <Link href={href(topic, type, query, page - 1)}>← 上一页</Link> : <span>← 上一页</span>}
          <span className="classic-life-pager__current">
            {page} / {totalPages}
          </span>
          {page < totalPages ? <Link href={href(topic, type, query, page + 1)}>下一页 →</Link> : <span>下一页 →</span>}
        </nav>
      )}
    </div>
  );
}
