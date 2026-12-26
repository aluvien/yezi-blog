"use client";

import Form from "next/form";
import { ArrowRight, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { LifeTab } from "@/lib/life";
import styles from "./PublicLifeView.module.css";

type Props = { query: string; topic: string; type: LifeTab };

export default function PublicLifeSearch({ query, topic, type }: Props) {
  const details = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = details.current!;
    function outside(event: MouseEvent) {
      if (root.open && !event.composedPath().includes(root)) root.open = false;
    }
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, []);

  return (
    <details
      id="public-life-search"
      ref={details}
      className={styles.search}
      open={Boolean(query)}
      onToggle={event => {
        if (!event.currentTarget.open) input.current?.form?.reset();
      }}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary
        className="entry-search-toggle"
        aria-label="搜索小记"
        onClick={event => {
          const root = details.current;
          if (!root || root.open) return;
          // 在点按事件内聚焦，手机浏览器才能同时弹出键盘。
          event.preventDefault();
          root.open = true;
          input.current?.focus();
        }}
      >
        <Search className="icon" aria-hidden="true" />
        <X className="icon" aria-hidden="true" strokeWidth={1.6} />
      </summary>
      <Form action="/life" className={styles.field} role="search" aria-label="搜索公开小记">
        <input ref={input} name="q" type="search" aria-label="搜索公开内容" placeholder="搜索公开内容"
          defaultValue={query} maxLength={120} enterKeyHint="search" autoComplete="off" />
        {topic && <input name="topic" type="hidden" value={topic} />}
        {type !== "all" && <input name="type" type="hidden" value={type} />}
        <button type="submit" aria-label="搜索"><ArrowRight size={16} aria-hidden="true" /></button>
      </Form>
    </details>
  );
}
