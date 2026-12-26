"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Search, X } from "lucide-react";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

const SearchDialog = dynamic(() => import("./SearchDialog"), { ssr: false });

export function SiteSearch({ postsOnly = false }: { postsOnly?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // 随笔页的快捷键与标题旁的放大镜共用入口。
    if (!postsOnly && pathname === PUBLIC_ROUTES.posts) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable
        || event.target.closest("input,textarea,select"))) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [data-site-search]')) return;
      event.preventDefault();
      const lifeSearch = document.getElementById("public-life-search");
      if (lifeSearch instanceof HTMLDetailsElement) {
        lifeSearch.open = true;
        lifeSearch.querySelector("input")?.focus();
        return;
      }
      setOpen(true);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [pathname, postsOnly]);

  const Icon = open ? X : Search;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={open ? "关闭搜索" : postsOnly ? "搜索随笔" : "打开搜索"}
        data-home={pathname === PUBLIC_ROUTES.home || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tooltip={postsOnly || open ? undefined : "站内搜索 (⌘/Ctrl K)"}
        className={postsOnly ? "entry-search-toggle" : "icon-button classic-search-trigger"}
        onClick={() => setOpen(value => !value)}
      >
        <Icon className="icon" aria-hidden="true" strokeWidth={open ? 1.6 : 2} />
      </button>
      {open && <SearchDialog trigger={trigger} initialScope={postsOnly || pathname === PUBLIC_ROUTES.posts ? "post" : "all"}
        onDismiss={() => setOpen(false)} />}
    </>
  );
}
