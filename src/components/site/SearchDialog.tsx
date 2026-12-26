"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Search, X } from "lucide-react";
import { SEARCH_SCOPES, type SearchScope, type SearchSuggestion } from "@/lib/public-search";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";
import styles from "./SearchDialog.module.css";

type ResponseState = { items: SearchSuggestion[]; total: number; error?: string };

export default function SearchDialog({ initialScope, onDismiss }: { initialScope: SearchScope; onDismiss: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState(initialScope);
  const [composing, setComposing] = useState(false);
  const [response, setResponse] = useState<ResponseState | null>(null);
  const [selected, setSelected] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const keyword = query.trim();
  const items = response?.items ?? [];

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    input.current?.focus({ preventScroll: true });
    return () => node.close();
  }, []);

  useEffect(() => {
    if (!keyword || composing) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: keyword, type: scope, view: "suggestions" });
        const request = await fetch(`/api/v1/search?${params}`, { signal: controller.signal, cache: "no-store" });
        if (!request.ok) throw new Error(request.status === 429 ? "搜索过于频繁，请稍后重试" : "搜索失败，请重试");
        const { data, meta } = await request.json();
        if (!controller.signal.aborted) setResponse({ items: data, total: meta.total });
      } catch (error) {
        if (!controller.signal.aborted) setResponse({
          items: [], total: 0, error: error instanceof TypeError ? "网络连接失败" : (error as Error).message,
        });
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [keyword, scope, composing, attempt]);

  function reset() {
    setSelected(0);
    setResponse(null);
  }

  function openResult(item?: SearchSuggestion) {
    if (!keyword || composing) return;
    const params = new URLSearchParams({ q: keyword });
    if (scope !== "all") params.set("type", scope);
    const href = item
      ? item.type === "post" ? PUBLIC_ROUTES.post(item.slug) : PUBLIC_ROUTES.moment(item.id)
      : `${PUBLIC_ROUTES.search}?${params}`;
    onDismiss();
    router.push(href);
  }

  const status = !keyword || composing ? "输入关键词，查找公开的随笔和絮语"
    : !response ? "搜索中…" : response.error || (items.length ? `找到 ${response.total} 条相关内容` : "没有找到相关内容，试试其他关键词");

  return createPortal(
    <dialog ref={dialog} className={styles.dialog} aria-label="站内搜索" onCancel={event => {
      event.preventDefault();
      if (!composing) onDismiss();
    }} onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}>
      <div className={styles.surface}>
        <div className={styles.header}>
          <Search size={20} aria-hidden="true" />
          <input
            ref={input} type="search" role="combobox" value={query} maxLength={100}
            aria-label="搜索随笔和絮语" aria-autocomplete="list" aria-expanded={items.length > 0}
            aria-controls={listId} aria-activedescendant={items[selected] ? `${listId}-${selected}` : undefined}
            autoComplete="off" placeholder="搜索随笔和絮语" enterKeyHint="search"
            onCompositionStart={() => { setComposing(true); reset(); }}
            onCompositionEnd={() => setComposing(false)}
            onChange={event => {
              if (event.target.value.trim() !== keyword) reset();
              setQuery(event.target.value);
            }}
            onKeyDown={event => {
              if (composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Escape") { event.preventDefault(); onDismiss(); }
              if (event.key === "Enter") { event.preventDefault(); openResult(items[selected]); }
              if (items.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                const next = (selected + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                setSelected(next);
                document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <button type="button" aria-label="关闭搜索" onClick={onDismiss}><X size={19} /></button>
        </div>
        <div className={styles.filters} role="group" aria-label="搜索范围">
          {SEARCH_SCOPES.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={scope === value} onClick={() => {
              if (scope !== value) { reset(); setScope(value); }
              input.current?.focus();
            }}>{label}</button>
          ))}
        </div>
        <div className={styles.list} id={listId} role="listbox" aria-label="匹配内容" hidden={!items.length}>
          {items.map((item, index) => (
            <div key={item.type + item.id} id={`${listId}-${index}`} role="option" aria-selected={selected === index}
              onMouseMove={() => setSelected(index)} onClick={() => openResult(item)} className={styles.result}>
              <span>{item.type === "post" ? "随笔" : "絮语"}</span>
              <strong>{item.title}</strong>
              <time dateTime={item.date}>{item.date}</time>
            </div>
          ))}
        </div>
        <div className={styles.footer}>
          <span role="status">{status}</span>
          {response?.error
            ? <button type="button" onClick={() => { reset(); setAttempt(attempt + 1); }}>重试</button>
            : items.length > 0
              ? <button type="button" onClick={() => openResult()}>查看全部 <ArrowUpRight size={14} /></button>
              : <span className={styles.hint}>↑ ↓ 选择　↵ 打开</span>}
        </div>
      </div>
    </dialog>, document.body,
  );
}
