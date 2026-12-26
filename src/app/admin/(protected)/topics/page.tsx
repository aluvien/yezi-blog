import Link from "next/link";
import { Search } from "lucide-react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { changeTopic } from "@/lib/actions/topics";
import { browseLibrary, isTopicType, listTopics, topicLabels, type Topic, type TopicItem } from "@/lib/db/topics";
import styles from "./topics.module.css";

function editLink({ type, id, url }: TopicItem) {
  switch (type) {
    case "note":
      return "/admin/knowledge?item=" + encodeURIComponent(url);
    case "reference":
      return "/admin/references?id=" + id;
    case "post":
      return "/admin/posts/" + id + "/edit";
    case "moment":
      return "/admin/moments/" + id + "/edit";
    case "github_repository":
      return url;
    case "life_event":
      return "/admin/life/milestones/" + id + "/edit";
    case "work":
      return "/admin/works/" + id + "/edit";
  }
}

function TopicForm({ topic }: { topic?: Topic }) {
  return (
    <form action={changeTopic} className={styles.controls}>
      <input type="hidden" name="action" value="save" />
      <input type="hidden" name="id" value={topic?.id || ""} />
      <input
        aria-label="主题名称"
        placeholder="例如 AI 与编程"
        name="name"
        required
        maxLength={50}
        defaultValue={topic?.name}
      />
      <label>
        顺序 <input aria-label="排序值" type="number" name="order" defaultValue={topic?.sort_order ?? 0} />
      </label>
      <select aria-label="主题可见性" name="visibility" defaultValue={topic?.visibility || "private"}>
        <option value="private">仅自己</option>
        <option value="public">公开主题</option>
      </select>
      <button className="admin-button admin-button-primary">{topic ? "保存设置" : "创建主题"}</button>
    </form>
  );
}

export default async function TopicsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const param = (name: string) => (typeof params[name] === "string" ? params[name].trim().slice(0, 120) : "");
  const topics = listTopics();
  const active = topics.find((t) => t.id === Number(param("id")));
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(param("page"))) || 1));
  const type = isTopicType(param("type")) ? param("type") : "";
  const keyword = param("q");
  const membersOnly = !!active && param("scope") === "members";
  const { items, hasMore } = browseLibrary({ topic: active?.id, page, type, keyword, membersOnly });
  const filters = new URLSearchParams({ type, q: keyword, scope: membersOnly ? "members" : "all" });
  if (active) filters.set("id", String(active.id));
  const href = (p: number) => "/admin/topics?" + filters + "&page=" + p;
  return (
    <div className={"admin-page admin-library-tools " + styles.workspace}>
      <AdminPageHeader
        title="主题管理"
        description="把零散的想法、收藏和作品放在一起。公开主题只展示原本就公开的内容。"
        actions={
          <Link href="/admin/organize" className="admin-button admin-button-secondary">
            辅助整理
          </Link>
        }
      />
      {param("error") && (
        <p role="alert">
          {param("error") === "restore"
            ? "正在恢复数据，请稍后重试。"
            : "操作未完成，请检查名称是否重复、是否选中内容或主题是否仍然存在。"}
        </p>
      )}
      <section className={"admin-card " + styles.panel}>
        <nav aria-label="我的主题" className={styles.pills}>
          <Link aria-current={!active ? "page" : undefined} href="/admin/topics">
            资料库
          </Link>
          {topics.map((t) => (
            <Link
              href={"/admin/topics?id=" + t.id + "&scope=members"}
              key={t.id}
              aria-current={active?.id === t.id ? "page" : undefined}
            >
              {t.name}{" "}
              <small>
                {t.count} · {t.visibility === "public" ? "公开" : "私密"}
              </small>
            </Link>
          ))}
        </nav>
        <details open={!topics.length}>
          <summary>＋ 新建主题</summary>
          <TopicForm />
        </details>
        {active && (
          <details key={active.id}>
            <summary>编辑「{active.name}」</summary>
            <TopicForm topic={active} />
            <form action={changeTopic} className={styles.controls}>
              <input type="hidden" name="id" value={active.id} />
              <input type="hidden" name="action" value="remove" />
              <select name="destination" aria-label="合并目标">
                <option value="">只删除主题，保留内容</option>
                {topics
                  .filter((t) => t.id !== active.id)
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      合并至 {t.name}（{t.visibility === "public" ? "公开" : "私密"}）
                    </option>
                  ))}
              </select>
              <label>
                <input type="checkbox" required name="confirm" /> 确认移除原主题
              </label>
              <button className="admin-button admin-button-secondary">确认操作</button>
            </form>
          </details>
        )}
      </section>
      <section className={"admin-card " + styles.panel}>
        <h2>{active?.name || "全部资料"}</h2>
        <form className={styles.controls} action="/admin/topics" role="search">
          {active && (
            <>
              <input type="hidden" name="id" value={active.id} />
              <select aria-label="筛选范围" name="scope" defaultValue={membersOnly ? "members" : "all"}>
                <option value="members">已加入</option>
                <option value="all">全部资料</option>
              </select>
            </>
          )}
          <select aria-label="内容类型" name="type" defaultValue={type}>
            <option value="">全部类型</option>
            {Object.entries(topicLabels).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="search"
            id="library-query"
            aria-label="搜索全部资料"
            name="q"
            placeholder="搜文章、收藏正文、备注、项目…"
            defaultValue={keyword}
            maxLength={120}
          />
          <button className="admin-button admin-button-secondary">
            <Search size={16} />
            搜索
          </button>
        </form>
        {active && membersOnly && (
          <Link className={styles.action} href={"/admin/topics?id=" + active.id}>
            ＋ 从全部资料中添加
          </Link>
        )}
        <form action={changeTopic}>
          <input type="hidden" name="id" value={active?.id || ""} />
          <input type="hidden" name="action" value="membership" />
          <input type="hidden" name="back" value={filters + "&page=" + page} />
          {items.map((item) => (
            <div className={styles.row} key={item.type + ":" + item.id}>
              {active && (
                <input type="checkbox" aria-label={"选择 " + item.title} name="item" value={item.type + ":" + item.id} />
              )}
              <small>{topicLabels[item.type]}</small>
              <Link href={editLink(item)}>{item.title || "无标题"}</Link>
              {!item.public && <small>私密</small>}
              {!!item.included && !membersOnly && <small>已加入</small>}
              <time>{item.time.slice(0, 10)}</time>
            </div>
          ))}
          {!items.length && <p className="admin-empty-state">这里暂时没有符合条件的资料。</p>}
          {active && !!items.length && (
            <div className={styles.controls}>
              {!membersOnly && (
                <button name="operation" value="add" className="admin-button admin-button-primary">
                  加入此主题
                </button>
              )}
              <button name="operation" value="remove" className="admin-button admin-button-secondary">
                移出此主题
              </button>
            </div>
          )}
        </form>
        {(page > 1 || hasMore) && (
          <nav className={styles.controls}>
            {page > 1 && <Link href={href(page - 1)}>← 上一页</Link>}第 {page} 页
            {hasMore && <Link href={href(page + 1)}>下一页 →</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
