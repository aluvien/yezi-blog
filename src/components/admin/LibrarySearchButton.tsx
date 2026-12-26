"use client";

import { ArrowUpRight, MessageCircle, Music2, PenLine, Search, ShieldCheck, Wind, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { searchKnowledgeAction } from "@/lib/knowledge/admin-actions";

type Result = Awaited<ReturnType<typeof searchKnowledgeAction>>[number];
const shortcuts = [
  { title: "写文章", href: "/admin/posts/new", group: "创作", keywords: "文章 写作 新建", icon: PenLine },
  { title: "写絮语", href: "/admin/moments/new", group: "创作", keywords: "絮语 动态 新建", icon: Wind },
  { title: "待审评论", href: "/admin/comments?status=pending", group: "管理", keywords: "待审核 评论", icon: MessageCircle },
  { title: "备份管理", href: "/admin/settings/backups", group: "管理", keywords: "备份 数据库", icon: ShieldCheck },
  { title: "音乐设置", href: "/admin/settings/music", group: "管理", keywords: "音乐 QQ 设置", icon: Music2 },
];

export default function LibrarySearchButton() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState("");
  const keyword = query.trim().toLowerCase();
  const actions = shortcuts.filter(item => `${item.title} ${item.keywords}`.toLowerCase().includes(keyword));
  const entries = [...actions, ...results];

  function open() {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    input.current?.focus();
  }

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable
        || event.target.closest("input, textarea, select"))) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);

  useEffect(() => {
    if (!query.trim() || composing) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const items = await searchKnowledgeAction(query);
        if (cancelled) return;
        setResults(items);
        setMessage(items.length ? `找到 ${items.length} 条知识库结果` : "没有找到相关知识库内容");
      } catch {
        if (!cancelled) setMessage("知识库搜索失败，请重试");
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, composing]);

  function navigate(href: string) {
    dialog.current?.close();
    router.push(href);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setResults([]);
    setSelected(0);
    setMessage("");
    dialog.current?.querySelector(".admin-search-results")?.scrollTo(0, 0);
  }

  return <>
    <button type="button" aria-label="搜索知识库" title="搜索知识库和快捷操作（⌘/Ctrl K）" className="admin-domain-chip" onClick={open}>
      <Search size={19} />
    </button>
    <dialog ref={dialog} aria-labelledby="knowledge-search-title" className="admin-knowledge-search"
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
      onClose={() => { updateQuery(""); setComposing(false); }}>
      <div className="admin-search-surface">
        <div className="admin-knowledge-search-header">
          <h2 id="knowledge-search-title" className="sr-only">搜索知识库</h2>
          <Search size={19} aria-hidden />
          <input ref={input} type="search" value={query} maxLength={120} aria-label="搜索知识库"
            placeholder="搜索知识库或快捷操作" autoComplete="off" aria-controls="admin-search-results"
            onChange={e => updateQuery(e.target.value)}
            onCompositionStart={() => { updateQuery(query); setComposing(true); }}
            onCompositionEnd={e => { updateQuery(e.currentTarget.value); setComposing(false); }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || composing || e.keyCode === 229) return;
              if (e.key === "Escape") { e.preventDefault(); dialog.current?.close(); }
              if ((e.key === "ArrowDown" || e.key === "ArrowUp") && entries.length) {
                e.preventDefault();
                const next = (selected + (e.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length;
                setSelected(next);
                document.getElementById(`admin-search-result-${next}`)?.scrollIntoView({ block: "nearest" });
              }
              if (e.key === "Enter" && entries[selected]) { e.preventDefault(); navigate(entries[selected].href); }
            }} />
          <button type="button" aria-label="关闭搜索" onClick={() => dialog.current?.close()}><X size={19} /></button>
        </div>
        <div className="admin-search-results" id="admin-search-results">
          {["创作", "管理", "知识库"].map(group => {
            const items = entries.filter(item => ("group" in item ? item.group : "知识库") === group);
            if (!items.length) return null;
            return <section key={group} aria-label={group}>
              <h3>{group}</h3>
              <ul aria-label={`${group}结果`}>
                {items.map(item => {
                  const i = entries.indexOf(item);
                  const Icon = "icon" in item ? item.icon : null;
                  return <li key={"key" in item ? item.key : item.href}>
                    <button type="button" id={`admin-search-result-${i}`} aria-current={selected === i || undefined}
                      onMouseMove={() => setSelected(i)} onFocus={() => setSelected(i)} onClick={() => navigate(item.href)}>
                      {Icon && <Icon size={17} aria-hidden />}
                      <strong>{item.title}</strong>
                      {"type" in item ? <small>{item.type} · {item.public ? "公开" : "私密"}</small> : <ArrowUpRight size={15} aria-hidden />}
                    </button>
                  </li>;
                })}
              </ul>
            </section>;
          })}
        </div>
        <p role="status" className="admin-knowledge-search-status">
          {message || (keyword && !composing ? "正在搜索知识库…" : "输入关键词查找收藏、随笔和絮语")}
        </p>
      </div>
    </dialog>
  </>;
}
