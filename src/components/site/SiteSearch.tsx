"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

const SearchDialog = dynamic(() => import("./SearchDialog"), { ssr: false });

export function SiteSearch({ postsOnly = false }: { postsOnly?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (postsOnly) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable
        || event.target.closest("input,textarea,select"))) return;
      // 「我的知识库」有独立的私密搜索和快捷键。
      if (pathname === PUBLIC_ROUTES.life && new URLSearchParams(location.search).get("view") === "mine") return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [pathname, postsOnly]);

  return (
    <>
      <button
        type="button"
        aria-label={postsOnly ? "搜索随笔" : "打开搜索"}
        data-home={pathname === PUBLIC_ROUTES.home || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tooltip={postsOnly ? undefined : "站内搜索 (⌘/Ctrl K)"}
        className={postsOnly ? "entry-search-toggle" : "icon-button classic-search-trigger"}
        onClick={() => setOpen(true)}
      >
        <Search className="icon" aria-hidden="true" strokeWidth={2} />
      </button>
      {open && <SearchDialog initialScope={postsOnly || pathname === PUBLIC_ROUTES.posts ? "post" : "all"} onDismiss={() => setOpen(false)} />}
    </>
  );
}
