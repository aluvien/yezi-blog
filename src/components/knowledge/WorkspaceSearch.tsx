"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { searchWorkspace } from "@/lib/knowledge/workspace-actions";
import styles from "./Workspace.module.css";

type Items = Extract<Awaited<ReturnType<typeof searchWorkspace>>, { ok: true }>["items"];

export default function WorkspaceSearch({
  kinds,
  onOpen,
  onSearch,
}: {
  kinds: Record<string, string>;
  onOpen: (uuid: string) => void;
  onSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Items>([]);
  const [selected, setSelected] = useState(-1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!query.trim()) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchWorkspace(query);
        if (cancelled) return;
        if (result.ok) setResults(result.items);
        else setError(result.error);
      } catch {
        if (!cancelled) setError("搜索失败，请稍后再试。");
      } finally {
        if (!cancelled) setPending(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (selected >= 0) active.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <form
      className={styles.form}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (results[selected]) onOpen(results[selected].uuid);
        else if (query.trim()) onSearch(query.trim());
      }}
    >
      <label>
        关键词
        <input
          type="search"
          autoFocus
          autoComplete="off"
          maxLength={120}
          value={query}
          aria-controls="workspace-search-results"
          aria-expanded={results.length > 0}
          aria-activedescendant={selected >= 0 ? "workspace-result-" + selected : undefined}
          role="combobox"
          aria-autocomplete="list"
          placeholder="搜索标题、正文、备注和批注"
          onChange={(event) => {
            setQuery(event.target.value);
            setPending(!!event.target.value.trim());
            setSelected(-1);
            setError("");
            setResults([]);
          }}
          onKeyDown={(event) => {
            if (!results.length || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "ArrowDown" ? selected + 1 : selected <= 0 ? results.length - 1 : selected - 1;
            setSelected(next % results.length);
          }}
        />
      </label>
      {pending && (
        <p role="status" className={styles.notice}>
          正在搜索…
        </p>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {query.trim() && !pending && !error && !results.length && (
        <p role="status" className={styles.notice}>
          没有匹配的资料。
        </p>
      )}
      <div id="workspace-search-results" role="listbox" aria-label="搜索结果" className={styles.results}>
        {results.map((item, index) => (
          <a
            key={item.uuid}
            ref={index === selected ? active : undefined}
            role="option"
            aria-selected={selected === index}
            id={"workspace-result-" + index}
            className={styles.entry}
            href={"/admin/knowledge?item=" + item.uuid}
            onClick={(event) => {
              event.preventDefault();
              onOpen(item.uuid);
            }}
          >
            <span className={styles.title}>{item.title || "无标题"}</span>
            <span className={styles.meta}>
              {kinds[item.type]} · {item.visible ? "公开" : "私密"}
            </span>
            {item.excerpt && <span className={styles.snippet}>{item.excerpt}</span>}
          </a>
        ))}
      </div>
      <button type="submit" disabled={!query.trim()} className={styles.primary}>
        <Search size={17} aria-hidden="true" />
        {selected >= 0 ? "打开资料" : "查看全部结果"}
      </button>
    </form>
  );
}
