"use client";

import { useEffect, useState } from "react";
import type { Attachment } from "@/lib/db";

export default function EditorGallery({
  selected,
  onToggle,
}: {
  selected: Attachment[];
  onToggle: (attachment: Attachment) => void;
}) {
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Attachment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({ page: String(page), q: keyword });
        const response = await fetch(`/api/admin/library/images?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { items: Attachment[]; hasMore: boolean };
        if (controller.signal.aborted) return;
        setItems(data.items);
        setHasMore(data.hasMore);
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("图片加载失败，请稍后重试。");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [page, keyword]);

  function changePage(next: number) {
    setPage(next);
    setLoading(true);
  }

  return (
    <fieldset className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
      <legend className="px-1 text-xs font-medium text-neutral-700">已上传图片</legend>
      <input
        type="search"
        aria-label="搜索图片"
        placeholder="按文件名搜索"
        value={keyword}
        onChange={(event) => {
          setKeyword(event.target.value);
          changePage(1);
        }}
        className="mb-2 w-full rounded-lg border border-neutral-300 px-2 py-1 text-sm"
      />
      {loading ? (
        <p className="text-xs text-neutral-500">正在加载…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-neutral-500">没有匹配的图片</p>
      ) : (
        <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1">
          {items.map((attachment) => {
            const active = selected.some((item) => item.id === attachment.id);
            return (
              <button
                key={attachment.id}
                type="button"
                aria-label={`选择图片：${attachment.original_name}`}
                aria-pressed={active}
                onClick={() => onToggle(attachment)}
                className={`overflow-hidden rounded-lg border text-left ${active ? "border-accent ring-2 ring-accent/20" : "border-neutral-200 hover:border-accent/50"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" src={attachment.path} alt="" className="aspect-square w-full object-cover" />
                <span className="block truncate px-1.5 py-1 text-[11px] text-neutral-600" title={attachment.original_name}>
                  {attachment.original_name}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-neutral-600">
        <button
          type="button"
          disabled={loading || page === 1}
          onClick={() => changePage(page - 1)}
          className="disabled:opacity-40"
        >
          上一页
        </button>
        <span>
          第 {page} 页 · 已选 {selected.length} 张
        </span>
        <button
          type="button"
          disabled={loading || !hasMore}
          onClick={() => changePage(page + 1)}
          className="disabled:opacity-40"
        >
          下一页
        </button>
      </div>
    </fieldset>
  );
}
