import Link from "next/link";
import { browsePublicTopic, topicLabels, type TopicItem, type TopicType, type Topic } from "@/lib/db/topics";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";
import styles from "./LifeTopics.module.css";

type Choice = Pick<Topic, "name" | "slug">;
const tabs: Record<string, TopicType> = {
  milestones: "life_event",
  works: "work",
  github: "github_repository",
  references: "reference",
  posts: "post",
  moments: "moment",
};
const labels: Record<string, string> = {
  all: "全部",
  milestones: "生活节点",
  works: "作品",
  github: "GitHub",
  references: "收藏引用",
  posts: "随笔",
  moments: "絮语",
};

function href(topic = "", type = "all", page = 1) {
  const params = new URLSearchParams();
  if (topic) params.set("topic", topic);
  if (type !== "all" && (topic || !["posts", "moments"].includes(type))) params.set("type", type);
  if (page > 1) params.set("page", String(page));
  return "/life" + (params.size ? "?" + params : "");
}

export function LifeTopics({ topics, slug = "", type }: { topics: Choice[]; slug?: string; type: string }) {
  if (!topics.length) return null;
  return (
    <nav className={styles.filters} aria-label="按主题筛选">
      <span>主题</span>
      {[{ slug: "", name: "全部" }, ...topics].map((t) => (
        <Link
          key={t.slug}
          prefetch={false}
          scroll={false}
          href={href(t.slug, type)}
          aria-current={t.slug === slug ? "page" : undefined}
        >
          {t.name}
        </Link>
      ))}
    </nav>
  );
}

function itemUrl(item: TopicItem) {
  if (item.type === "post") return PUBLIC_ROUTES.post(item.url);
  if (item.type === "moment") return PUBLIC_ROUTES.moment(item.id);
  if (item.type === "life_event") return "/life?type=milestones&page=" + item.url + "#life-life-event-" + item.id;
  return /^(https?:\/\/|\/(?!\/))/i.test(item.url) ? item.url : "";
}

export function TopicResults({
  topics,
  slug,
  filter,
  page,
  classic,
}: {
  topics: Choice[];
  slug: string;
  filter: string;
  page: number;
  classic: boolean;
}) {
  const type = Object.hasOwn(tabs, filter) ? filter : "all";
  const limit = 12;
  const { items, total, counts } = browsePublicTopic(slug, type === "all" ? "" : tabs[type], page, limit);
  const count = (key: string) => (key === "all" ? total : counts[tabs[key]] || 0);
  const pages = Math.ceil(count(type) / limit);
  return (
    <div className={classic ? "classic-life-page" : "mx-auto max-w-[860px] py-8 md:py-12"}>
      {classic ? (
        <>
          <div className="page-header reader-exit-anchor">
            <h1 className="page-title">生活小记</h1>
            <span className="page-subtitle">不曾虚度的光</span>
          </div>
          <div className="intro prose classic-life-intro">
            <p>
              时间流经我们，如同风穿过回廊。
              <br />
              为值得记下的片刻，留一份文字备份。
            </p>
          </div>
        </>
      ) : (
        <h1 className="mb-6 text-2xl font-semibold">小记</h1>
      )}
      <nav className={classic ? "life-tabs life-tabs--classic" : styles.types} aria-label="小记分类">
        <ul>
          {Object.entries(labels).map(([key, label]) => (
            <li key={key}>
              <Link
                prefetch={false}
                scroll={false}
                href={href(slug, key)}
                className={key === type ? "is-active" : ""}
                aria-current={key === type ? "page" : undefined}
              >
                {label} <span className="life-tabs__count">{count(key)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <LifeTopics topics={topics} slug={slug} type={type} />
      {!items.length && <p className="classic-life-empty">这个主题下暂无此类内容。</p>}
      <div className={classic ? "memo-content prose classic-life-content classic-life-content--flat" : ""}>
        <div className={classic ? "classic-life-timeline" : styles.list}>
          {items.map((item) => {
            const url = itemUrl(item);
            const external = /^https?:/i.test(url);
            const title = item.title || "无标题";
            return (
              <article className={classic ? "classic-life-timeline__item" : styles.row} key={item.type + item.id}>
                <time className="classic-life-timeline__date" dateTime={item.time}>
                  {item.time.slice(0, 10)}
                </time>
                <div className="classic-life-timeline__content">
                  <h3>
                    <span className="classic-life-timeline__kind">{topicLabels[item.type]}</span>
                    <span className="classic-life-timeline__separator"> · </span>
                    {url ? (
                      <a
                        href={url}
                        target={external ? "_blank" : undefined}
                        rel={external ? "noopener noreferrer" : undefined}
                      >
                        {title}
                        {external ? " ↗" : ""}
                      </a>
                    ) : (
                      title
                    )}
                  </h3>
                  {item.recommendation && <p className={styles.note}>{item.recommendation}</p>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
      {pages > 1 && (
        <nav className="classic-life-pager" aria-label="小记分页">
          {page > 1 ? <Link href={href(slug, type, page - 1)}>← 上一页</Link> : <span />}
          <span>
            {page} / {pages}
          </span>
          {page < pages && <Link href={href(slug, type, page + 1)}>下一页 →</Link>}
        </nav>
      )}
    </div>
  );
}
