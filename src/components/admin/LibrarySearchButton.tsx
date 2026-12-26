"use client";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { searchKnowledgeAction } from "@/lib/knowledge/admin-actions";

type Result = Awaited<ReturnType<typeof searchKnowledgeAction>>[number];
export default function LibrarySearchButton() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState("");
  const open = () => { if (!dialog.current?.open) { dialog.current?.showModal(); requestAnimationFrame(() => input.current?.focus()); } };
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        event.preventDefault(); open();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  useEffect(() => {
    if (!query.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setMessage("搜索中…");
      void searchKnowledgeAction(query).then((items) => {
        if (!cancelled) { setResults(items); setSelected(0); setMessage(items.length ? `找到 ${items.length} 条结果` : "没有找到相关内容"); }
      }).catch(() => { if (!cancelled) setMessage("搜索失败，请重试"); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);
  function navigate(item: Result) { dialog.current?.close(); router.push(item.href); }
  return <>
    <button type="button" aria-label="搜索知识库" title="搜索知识库（⌘ K）" className="admin-domain-chip" onClick={open}><Search size={19} /></button>
    <dialog ref={dialog} aria-labelledby="knowledge-search-title" className="admin-knowledge-search" onClose={() => { setQuery(""); setResults([]); }}>
      <div className="admin-knowledge-search-header"><h2 id="knowledge-search-title">搜索知识库</h2><button type="button" aria-label="关闭搜索" onClick={() => dialog.current?.close()}><X size={20} /></button></div>
      <input ref={input} type="search" value={query} maxLength={120} aria-label="搜索知识库" placeholder="搜索标题、正文、备注或来源" onChange={e => { setQuery(e.target.value); if (!e.target.value.trim()) { setResults([]); setMessage(""); } }} onKeyDown={e => {
        if (e.key === "ArrowDown" && results.length) { e.preventDefault(); setSelected(i => (i + 1) % results.length); }
        if (e.key === "ArrowUp" && results.length) { e.preventDefault(); setSelected(i => (i + results.length - 1) % results.length); }
        if (e.key === "Enter" && results[selected]) { e.preventDefault(); navigate(results[selected]); }
      }} />
      <p role="status" className="admin-knowledge-search-status">{message || "输入关键词查找收藏、文章、絮语和项目"}</p>
      <ul aria-label="搜索结果">{results.map((item, index) => <li key={item.key}><button type="button" className={selected === index ? "is-selected" : ""} onMouseEnter={() => setSelected(index)} onClick={() => navigate(item)}><strong>{item.title}</strong><small>{item.type} · {item.public ? "公开" : "私密"}</small></button></li>)}</ul>
    </dialog>
  </>;
}
