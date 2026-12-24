import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MomentFeedPage, MomentFilter } from "@/lib/moment-feed";

const unfiltered = { year: "", query: "" };
type PageRequest = MomentFilter & { older?: number; newer?: number; anchor?: number; top?: number };

export function useMomentFeed(initial: MomentFeedPage) {
  const [page, setPage] = useState(initial);
  const [filter, setFilter] = useState(unfiltered);
  const [request, setRequest] = useState<PageRequest | null>(null);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef<{ id: number; top?: number } | null>(null);

  function changeFilter(next: MomentFilter) {
    setFilter(next);
    setFailed(false);
    if (next.query.trim() || next.year) setRequest(next);
    else {
      setRequest(null);
      setPage(initial);
    }
  }

  // Store a single visible card in the history entry, never the whole loaded feed.
  useEffect(() => {
    if (request) return;
    function remember() {
      const container = list.current;
      if (!container || !container.getClientRects().length) return;
      const card = Array.from(container.children).find(item => item.getBoundingClientRect().bottom > 0);
      const position = card && (page.hasNewer || page.items.length > initial.items.length || filter.query || filter.year)
        ? { ...filter, anchor: Number(card.getAttribute("data-bit-key")), top: card.getBoundingClientRect().top }
        : null;
      if (position || history.state?.momentPosition) {
        history.replaceState({ ...history.state, momentPosition: position }, "");
      }
    }
    function leaving(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest("a[href]")) remember();
    }
    window.addEventListener("scrollend", remember);
    document.addEventListener("click", leaving, true);
    return () => {
      window.removeEventListener("scrollend", remember);
      document.removeEventListener("click", leaving, true);
    };
  }, [filter, initial.items.length, page, request]);

  // Fragments never reach the server. Load a window around a shared link or restored card.
  useEffect(() => {
    function followHash() {
      const match = /^#moment-(\d+)$/.exec(window.location.hash);
      if (!match) {
        const saved = history.state?.momentPosition;
        if (saved) {
          setFilter({ year: saved.year, query: saved.query });
          setRequest(saved);
        }
        return;
      }
      const anchor = Number(match[1]);
      const target = document.getElementById(`moment-${anchor}`);
      if (target) {
        target.scrollIntoView({ block: "start" });
        return;
      }
      setFilter(unfiltered);
      setFailed(false);
      setRequest({ ...unfiltered, anchor });
    }
    followHash();
    window.addEventListener("hashchange", followHash);
    return () => window.removeEventListener("hashchange", followHash);
  }, []);

  useEffect(() => {
    if (!request || failed) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { year, query, older, newer, anchor } = request;
    const params = new URLSearchParams({ year, q: query.trim() });
    if (older) params.set("older", String(older));
    if (newer) params.set("newer", String(newer));
    if (anchor) params.set("anchor", String(anchor));

    async function load() {
      try {
        const response = await fetch(`/api/moments/feed?${params}`, { signal, cache: "no-store" });
        if (signal.aborted) return;
        if (response.status === 404 && (older || newer)) {
          // A concurrent deletion invalidated the cursor. Refresh the current filter.
          setRequest({ query, year });
          return;
        }
        if (!response.ok) throw new Error("加载失败");
        const next: MomentFeedPage = await response.json();
        if (signal.aborted) return;
        if (anchor) scroll.current = { id: anchor, top: request?.top };
        if (newer) scroll.current = { id: newer, top: list.current?.firstElementChild?.getBoundingClientRect().top };
        setPage(current => {
          if (older) return { ...next, hasNewer: current.hasNewer, items: [...current.items, ...next.items] };
          if (newer) return { ...next, hasOlder: current.hasOlder, items: [...next.items, ...current.items] };
          return next;
        });
        setRequest(null);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    const timer = window.setTimeout(load, query && !older && !newer ? 150 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request, failed]);

  // Inserting newer cards above a deep link must not move the card being read.
  useLayoutEffect(() => {
    const position = scroll.current;
    scroll.current = null;
    if (!position) return;
    const target = document.getElementById(`moment-${position.id}`);
    if (!target) return;
    if (position.top === undefined) target.scrollIntoView({ block: "start", behavior: "instant" });
    else window.scrollBy({ top: target.getBoundingClientRect().top - position.top, behavior: "instant" });
  }, [page]);

  useEffect(() => {
    const first = list.current?.firstElementChild;
    const last = list.current?.lastElementChild;
    if (request || !first || !last || (!page.hasNewer && !page.hasOlder)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        if (entry.target === first && page.hasNewer) setRequest({ ...filter, newer: page.items[0].id });
        else if (entry.target === last && page.hasOlder) setRequest({ ...filter, older: page.items[page.items.length - 1].id });
        break;
      }
    }, { rootMargin: "400px 0px" });
    if (page.hasNewer) observer.observe(first);
    if (page.hasOlder) observer.observe(last);
    return () => observer.disconnect();
  }, [page, request, filter]);

  return { page, list, filter, changeFilter, failed, retry: () => setFailed(false) };
}
