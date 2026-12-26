"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronRight, FilePlus2, Link2, Pencil, Search, SlidersHorizontal, X } from "lucide-react";
import { captureKnowledge, saveWorkspaceTopic } from "@/lib/knowledge/workspace-actions";
import styles from "./Workspace.module.css";
import WorkspaceSearch from "./WorkspaceSearch";
import { workspaceUrl, type Choice, type Filters, type FilterOptions } from "./WorkspaceParams";

export function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label={title}
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className={styles.panelHeading}>
        <h2>{title}</h2>
        <button type="button" className={styles.icon} aria-label="关闭" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function QuickCapture({ kind, onOpen }: { kind: "text" | "link"; onOpen: (id: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState<{ uuid?: string; message: string }>();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const value = String(new FormData(event.currentTarget).get("input") || "");
    setError("");
    start(async () => {
      try {
        const result = await captureKnowledge(kind, value);
        if (!result.ok) return setError(result.error);
        form.current?.reset();
        setSaved(result);
        router.refresh();
      } catch {
        setError("保存失败，请检查网络和登录状态后重试。");
      }
    });
  }
  return (
    <form
      ref={form}
      className={styles.form}
      onSubmit={submit}
      onChange={() => {
        setError("");
        setSaved(undefined);
      }}
    >
      {kind === "text" ? (
        <label>
          随手记下想法
          <textarea
            autoFocus
            required
            name="input"
            rows={6}
            maxLength={20000}
            placeholder="第一行会作为列表标题"
            disabled={pending}
          />
        </label>
      ) : (
        <label>
          网页链接
          <input
            autoFocus
            required
            name="input"
            type="url"
            placeholder="粘贴网页、公众号文章或 GitHub 链接"
            maxLength={2000}
            disabled={pending}
          />
        </label>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className={styles.notice}>
          {saved.message}
        </p>
      )}
      <div className={styles.actions}>
        {saved ? (
          <>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setSaved(undefined);
                form.current?.querySelector<HTMLElement>("[name=input]")?.focus();
              }}
            >
              继续收集
            </button>
            {saved.uuid && (
              <button type="button" className={styles.primary} onClick={() => onOpen(saved.uuid!)}>
                打开资料
              </button>
            )}
          </>
        ) : (
          <button type="submit" className={styles.primary} disabled={pending}>
            {pending ? "保存中…" : kind === "link" ? "收藏链接" : "保存记录"}
          </button>
        )}
      </div>
    </form>
  );
}

export function TopicForm({ topic, close }: { topic?: Choice; close: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (
          form.get("visibility") === "public" &&
          topic?.visibility !== "public" &&
          !window.confirm("公开此主题后，访客可以看到主题名称及其中已公开的内容。继续公开？")
        )
          return;
        start(async () => {
          try {
            const result = await saveWorkspaceTopic(form);
            if (!result.ok) return setError(result.error);
            close();
            router.refresh();
          } catch {
            setError("保存失败，请稍后重试。");
          }
        });
      }}
    >
      <input type="hidden" name="id" value={topic?.id ?? 0} />
      <label>
        主题名称
        <input autoFocus name="name" required maxLength={50} defaultValue={topic?.name} placeholder="例如 AI 与编程" />
      </label>
      <label>
        可见性
        <select name="visibility" defaultValue={topic?.visibility ?? "private"}>
          <option value="private">仅自己</option>
          <option value="public">公开主题</option>
        </select>
      </label>
      <label>
        排列顺序
        <input name="order" type="number" step={1} defaultValue={topic?.sort_order ?? 0} />
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <button type="submit" className={styles.primary} disabled={pending}>
        {pending ? "保存中…" : "保存主题"}
      </button>
    </form>
  );
}

export function WorkspaceControls({
  filters,
  topics,
  kinds,
  counts,
  selected,
}: FilterOptions & {
  filters: Filters;
  counts: Record<string, number>;
  selected: boolean;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState<"text" | "link" | "filters" | "topic" | "search" | null>(null);
  const [topic, setTopic] = useState<Choice>();
  const go = (values: Record<string, string | number | undefined>) => {
    setSheet(null);
    router.push(workspaceUrl(filters, values), { scroll: false });
  };
  const close = () => setSheet(null);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]"))
        return;
      event.preventDefault();
      setSheet("search");
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, []);
  const tabs = {
    inbox: "收集箱",
    recent: "最近",
    starred: "星标",
    unread: "待读",
    all: "全部",
    topics: "主题",
    excerpts: "摘录",
    archived: "已归档",
  };
  const chosen = topics.find((item) => item.id === filters.topic);
  const hasFilters = filters.kind || filters.topic || filters.tag || filters.q;
  const reset = { q: "", kind: "", topic: 0, tag: "", page: 1 };
  return (
    <>
      <header className={styles.heading}>
        <h1>小记</h1>
        <nav aria-label="浏览模式">
          <Link href="/life" prefetch={false}>
            公开浏览
          </Link>
          <span aria-current="page">我的知识库</span>
        </nav>
      </header>
      <form
        className={styles.search}
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const q = String(new FormData(event.currentTarget).get("q") || "").trim();
          go({ tab: filters.tab === "excerpts" ? "excerpts" : "all", q, page: 1 });
        }}
      >
        <Search size={18} aria-hidden="true" />
        <input
          key={filters.q}
          name="q"
          aria-label="搜索知识库"
          type="search"
          autoComplete="off"
          defaultValue={filters.q}
          placeholder={filters.tab === "excerpts" ? "搜索摘录和批注" : "搜索标题、正文、备注和批注"}
          maxLength={120}
        />
        <button type="button" className={styles.shortcut} aria-label="打开全局搜索" onClick={() => setSheet("search")}>
          <kbd>⌘ K</kbd>
        </button>
        <button type="submit" className={styles.button}>
          搜索
        </button>
      </form>
      <div className={styles.tools}>
        <button type="button" className={styles.primary} onClick={() => go({ new: "note" })}>
          <FilePlus2 size={17} aria-hidden="true" />
          写笔记
        </button>
        <button type="button" className={styles.button} onClick={() => setSheet("link")}>
          <Link2 size={16} aria-hidden="true" />
          收藏链接
        </button>
        <button type="button" className={styles.button} onClick={() => setSheet("text")}>
          <Pencil size={15} aria-hidden="true" />
          快速记录
        </button>
        {filters.tab !== "topics" && filters.tab !== "excerpts" && (
          <button type="button" className={styles.tool} onClick={() => setSheet("filters")}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            筛选
          </button>
        )}
      </div>
      <nav aria-label="知识库视图" className={styles.tabs}>
        {Object.entries(tabs).map(([tab, label]) => (
          <a
            key={tab}
            href={workspaceUrl(filters, { ...reset, tab })}
            aria-current={tab === filters.tab ? "page" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              go({ ...reset, tab });
            }}
          >
            {label}
            {tab === "inbox" && counts.inbox > 0 && <small>{counts.inbox}</small>}
          </a>
        ))}
      </nav>
      {hasFilters && (
        <div className={styles.filters}>
          {filters.q && <span className={styles.pill}>{filters.q}</span>}
          {chosen && <span className={styles.pill}>{chosen.name}</span>}
          {filters.kind && <span className={styles.pill}>{kinds[filters.kind]}</span>}
          {filters.tag && <span className={styles.pill}>#{filters.tag}</span>}
          <button type="button" className={styles.button} onClick={() => go(reset)}>
            清除筛选
          </button>
        </div>
      )}
      {filters.tab === "topics" && !selected && (
        <section aria-label="主题管理">
          <div className={styles.panelHeading}>
            <h2>我的主题</h2>
            <button
              className={styles.button}
              type="button"
              onClick={() => {
                setTopic(undefined);
                setSheet("topic");
              }}
            >
              新建主题
            </button>
          </div>
          {topics.length === 0 && <p className={styles.empty}>创建主题，把围绕同一问题的资料放在一起。</p>}
          {topics.map((item) => (
            <div key={item.id} className={styles.row}>
              <Link
                prefetch={false}
                className={styles.entry}
                href={workspaceUrl(filters, { ...reset, tab: "all", topic: item.id })}
              >
                <span className={styles.title}>{item.name}</span>
                <span className={styles.meta}>
                  {item.visibility === "public" ? "公开" : "私密"} · {item.count} 条资料
                </span>
              </Link>
              <button
                className={styles.icon}
                type="button"
                aria-label={`编辑主题 ${item.name}`}
                onClick={() => {
                  setTopic(item);
                  setSheet("topic");
                }}
              >
                <Pencil size={17} aria-hidden="true" />
              </button>
              <ChevronRight size={16} aria-hidden="true" />
            </div>
          ))}
        </section>
      )}
      {sheet === "search" && (
        <Sheet title="搜索知识库" close={close}>
          <WorkspaceSearch
            kinds={kinds}
            onOpen={(item) => go({ item })}
            onSearch={(q) => go({ ...reset, tab: "all", q })}
          />
        </Sheet>
      )}
      {sheet === "topic" && (
        <Sheet title={topic ? "编辑主题" : "新建主题"} close={close}>
          <TopicForm topic={topic} close={close} />
        </Sheet>
      )}
      {sheet === "filters" && (
        <Sheet title="筛选资料" close={close}>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              go({
                page: 1,
                kind: String(data.get("kind")),
                topic: Number(data.get("topic")),
                tag: String(data.get("tag")).trim(),
              });
            }}
          >
            <label>
              主题
              <select name="topic" defaultValue={filters.topic}>
                <option value={0}>全部主题</option>
                {topics.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              内容类型
              <select name="kind" defaultValue={filters.kind}>
                <option value="">全部类型</option>
                {Object.entries(kinds).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              标签
              <input name="tag" defaultValue={filters.tag} maxLength={80} placeholder="输入完整标签" />
            </label>
            <div className={styles.actions}>
              <button type="button" className={styles.button} onClick={() => go(reset)}>
                重置
              </button>
              <button type="submit" className={styles.primary}>
                应用筛选
              </button>
            </div>
          </form>
        </Sheet>
      )}
      {(sheet === "link" || sheet === "text") && (
        <Sheet title={sheet === "text" ? "快速记录" : "收藏链接"} close={close}>
          <QuickCapture kind={sheet} onOpen={(id) => go({ item: id })} />
        </Sheet>
      )}
    </>
  );
}
