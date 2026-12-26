"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ArrowLeft, Check, Ellipsis, Inbox, Star } from "lucide-react";
import { changeKnowledgeState, saveWorkspaceDetails } from "@/lib/knowledge/workspace-actions";
import type { KnowledgeItem } from "@/lib/knowledge/types";
import { formatDate } from "@/lib/format";
import { Sheet, WorkspaceControls } from "./WorkspaceControls";
import { workspaceUrl, type Choice, type Filters, type FilterOptions } from "./WorkspaceParams";
import styles from "./Workspace.module.css";
import LinkPicker from "./LinkPicker";
import links from "./Connections.module.css";

const NoteEditor = dynamic(() => import("./NoteEditor"), {
  loading: () => <p role="status">正在打开笔记…</p>,
});

type Status = { message: string; failed?: boolean };
type Props = FilterOptions & {
  filters: Filters;
  items: KnowledgeItem[];
  counts: Record<string, number>;
  total: number;
  hasMore: boolean;
  selected?: KnowledgeItem;
  missing: boolean;
  creating: boolean;
  attached: number[];
  children: ReactNode;
};

function Membership({ uuid, topics, attached }: { uuid: string; topics: Choice[]; attached: number[] }) {
  const [status, setStatus] = useState<Status>();
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <details className={styles.membership}>
      <summary>所属主题{attached.length ? `（${attached.length}）` : ""}</summary>
      {topics.length === 0 ? (
        <p className={styles.notice}>在「主题」中创建第一个主题，即可把资料加入其中。</p>
      ) : (
        <form
          className={styles.form}
          onChange={() => setStatus(undefined)}
          onSubmit={(event) => {
            event.preventDefault();
            const body = new FormData(event.currentTarget);
            start(async () => {
              try {
                const result = await saveWorkspaceDetails(uuid, body);
                if (!result.ok) return setStatus({ failed: true, message: result.error });
                setStatus({ message: result.message });
                router.refresh();
              } catch {
                setStatus({ failed: true, message: "保存失败，请稍后重试。" });
              }
            });
          }}
        >
          <fieldset>
            <legend className="sr-only">选择主题</legend>
            {topics.map((topic) => (
              <label key={topic.id} className={styles.choice}>
                <input type="checkbox" name="topic" value={topic.id} defaultChecked={attached.includes(topic.id)} />
                {topic.name}
              </label>
            ))}
          </fieldset>
          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? "保存中…" : "保存主题"}
            </button>
            {status && (
              <span className={status.failed ? styles.error : styles.notice} role="status">
                {status.message}
              </span>
            )}
          </div>
        </form>
      )}
    </details>
  );
}

// Keep the live editor mounted during the first autosave so typing and selection survive.
function NewNote({ topics, close }: { topics: Choice[]; close: () => void }) {
  const [created, setCreated] = useState("");
  return (
    <>
      <NoteEditor onClose={close} onCreated={setCreated} />
      {created && (
        <>
          <Membership uuid={created} topics={topics} attached={[]} />
          <section className={links.links} aria-label="相关内容">
            <div className={links.top}>
              <strong>相关内容</strong>
              <LinkPicker uuid={created} />
            </div>
          </section>
        </>
      )}
    </>
  );
}

export default function WorkspaceList({
  filters,
  items,
  counts,
  total,
  hasMore,
  selected,
  missing,
  creating,
  topics,
  kinds,
  attached,
  children,
}: Props) {
  const router = useRouter();
  const [menu, setMenu] = useState<KnowledgeItem>();
  const [status, setStatus] = useState<Status>();
  const [busy, start] = useTransition();
  const panel = useRef<HTMLElement>(null);
  const position = useRef<{ uuid: string; y: number } | null>(null);
  const selectedId = selected?.uuid || (creating ? "new" : missing ? "missing" : "");
  const showList = filters.tab !== "topics" && filters.tab !== "excerpts";
  const returnHref = workspaceUrl(filters);

  useEffect(() => {
    const restore = position.current;
    if (selectedId) {
      if (!creating) panel.current?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 950px)").matches) {
        document.querySelector(".admin-workspace-scroll")?.scrollTo({ top: 0, behavior: "instant" });
      }
    } else if (restore) {
      document.getElementById("knowledge-" + restore.uuid)?.focus({ preventScroll: true });
      document.querySelector(".admin-workspace-scroll")?.scrollTo({ top: restore.y, behavior: "instant" });
      position.current = null;
    }
  }, [selectedId, creating]);

  useEffect(() => {
    // A restored browser snapshot must recheck the session before displaying private data.
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  function close() {
    setStatus(undefined);
    router.replace(returnHref, { scroll: false });
    router.refresh();
  }

  function change(item: KnowledgeItem, field: "starred" | "inbox" | "archived" | "read", value: boolean) {
    if (busy) return;
    setMenu(undefined);
    setStatus(undefined);
    start(async () => {
      try {
        const result = await changeKnowledgeState(item.uuid, field, value);
        if (!result.ok) return setStatus({ failed: true, message: result.error });
        setStatus({ message: result.message });
        router.refresh();
      } catch {
        setStatus({ failed: true, message: "更新失败，请检查网络和登录状态。" });
      }
    });
  }

  function itemActions(item: KnowledgeItem) {
    return (
      <>
        <button
          type="button"
          className={styles.icon}
          disabled={busy}
          aria-pressed={!!item.starred}
          aria-label={item.starred ? "取消星标" : "加星标"}
          title={item.starred ? "取消星标" : "加星标"}
          onClick={() => change(item, "starred", !item.starred)}
        >
          <Star size={18} fill={item.starred ? "currentColor" : "none"} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.icon}
          disabled={busy}
          aria-label={`更多操作 ${item.title || "无标题"}`}
          onClick={() => setMenu(item)}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </button>
      </>
    );
  }

  return (
    <div className={styles.workspace} data-workspace="">
      <div className={styles.navigation} data-selected={!!selectedId}>
        <WorkspaceControls filters={filters} topics={topics} kinds={kinds} counts={counts} selected={!!selectedId} />
      </div>
      {status && (
        <p role={status.failed ? "alert" : "status"} className={status.failed ? styles.error : styles.notice}>
          {status.message}
        </p>
      )}
      <div className={styles.split} data-selected={!!selectedId} data-list={showList}>
        {showList && (
          <div className={styles.list} aria-label="知识列表">
            {items.map((item) => (
              <div className={styles.row} key={item.uuid} data-selected={selectedId === item.uuid}>
                <Link
                  id={"knowledge-" + item.uuid}
                  className={styles.entry}
                  prefetch={false}
                  scroll={false}
                  href={workspaceUrl(filters, { item: item.uuid })}
                  aria-current={selectedId === item.uuid ? "true" : undefined}
                  onClick={(event) => {
                    const scroll = event.currentTarget.closest(".admin-workspace-scroll");
                    if (!selectedId && scroll) position.current = { uuid: item.uuid, y: scroll.scrollTop };
                    setStatus(undefined);
                  }}
                >
                  <span className={styles.title}>{item.title || "无标题"}</span>
                  <span className={styles.meta}>
                    <span>{kinds[item.type]}</span>
                    <span>{item.public ? "公开" : "私密"}</span>
                    {item.source && item.source !== item.title && <span>{item.source}</span>}
                    {item.type === "reference" && (
                      <span>
                        {item.read ? "已读" : item.progress > 0 ? `已读 ${Math.round(item.progress * 100)}%` : "待读"}
                      </span>
                    )}
                    {item.archived ? <span>已归档</span> : null}
                    <time dateTime={item.time}>{formatDate(item.time)}</time>
                  </span>
                  {filters.q && item.excerpt && <span className={styles.snippet}>{item.excerpt}</span>}
                </Link>
                {itemActions(item)}
              </div>
            ))}
            {!items.length && (
              <div className={styles.empty}>
                <p>
                  {filters.q || filters.topic || filters.kind || filters.tag
                    ? "没有匹配的资料，可尝试清除筛选。"
                    : filters.tab === "inbox"
                      ? "收集箱已清空。新收藏和笔记会在这里等你整理。"
                      : "这里还没有资料。"}
                </p>
                {filters.tab !== "all" && (
                  <Link prefetch={false} className={styles.button} href="/admin/knowledge?tab=all">
                    查看全部资料
                  </Link>
                )}
              </div>
            )}
            {(filters.page > 1 || hasMore) && (
              <nav aria-label="知识库分页" className={styles.pager}>
                {filters.page > 1 ? (
                  <Link prefetch={false} href={workspaceUrl(filters, { page: filters.page - 1 })}>
                    上一页
                  </Link>
                ) : (
                  <span />
                )}
                <span>
                  第 {filters.page} 页 · 共 {total} 条
                </span>
                {hasMore ? (
                  <Link prefetch={false} href={workspaceUrl(filters, { page: filters.page + 1 })}>
                    下一页
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </div>
        )}
        {selectedId ? (
          <section ref={panel} tabIndex={-1} className={styles.panel} aria-label="资料详情">
            <div className={styles.panelHeading}>
              {creating || selected?.type === "note" ? (
                <span className={styles.meta}>笔记</span>
              ) : (
                <button type="button" className={styles.button} onClick={close}>
                  <ArrowLeft size={16} aria-hidden="true" />
                  返回列表
                </button>
              )}
              {selected && <div className={styles.actions}>{itemActions(selected)}</div>}
            </div>
            {creating ? (
              <NewNote topics={topics} close={close} />
            ) : selected?.type === "note" ? (
              <NoteEditor key={selected.uuid} uuid={selected.uuid} onClose={close} />
            ) : missing ? (
              <p role="status">资料已移除或不存在。</p>
            ) : null}
            {selected && selected.type !== "reference" && (
              <Membership key={`membership-${selected.uuid}`} uuid={selected.uuid} topics={topics} attached={attached} />
            )}
            {children}
          </section>
        ) : (
          children
        )}
      </div>
      {menu && (
        <Sheet title={menu.title || "无标题"} close={() => setMenu(undefined)}>
          <div className={styles.menu}>
            <button type="button" className={styles.button} onClick={() => change(menu, "inbox", !menu.inbox)}>
              {menu.inbox ? <Check size={17} /> : <Inbox size={17} />}
              {menu.inbox ? "完成整理" : "放回收集箱"}
            </button>
            {menu.type === "reference" && (
              <button type="button" className={styles.button} onClick={() => change(menu, "read", !menu.read)}>
                <Check size={17} />
                {menu.read ? "标为待读" : "标为读完"}
              </button>
            )}
            <button type="button" className={styles.button} onClick={() => change(menu, "archived", !menu.archived)}>
              <Archive size={17} />
              {menu.archived ? "取消归档" : "归档"}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
