"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { inspectEditorContentAction, searchEditorReferencesAction } from "@/lib/actions/editor";
import type { LinkedPost } from "@/lib/admin/editor-references";
import type { ArticleReferenceSnapshot } from "@/lib/article-reference";

type Source = Awaited<ReturnType<typeof searchEditorReferencesAction>>[number];
type Inspection = Awaited<ReturnType<typeof inspectEditorContentAction>>;

export function EditorSources({
  topics,
  insert,
}: {
  topics: { id: number; name: string }[];
  insert: (snapshot: ArticleReferenceSnapshot) => void;
}) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [topic, setTopic] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [matches, setMatches] = useState<Source[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchEditorReferencesAction(keyword, topic ? Number(topic) : undefined, favorite)
        .then((items) => {
          if (!cancelled) {
            setMatches(items);
            setError("");
          }
        })
        .catch(() => {
          if (!cancelled) setError("检索失败，请稍后重试。");
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, keyword, topic, favorite]);

  return (
    <details className="admin-card admin-editor-section" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">从收藏插入引用</summary>
      {open && (
        <div className="mt-3 flex flex-col gap-2 text-xs">
          <input
            type="search"
            aria-label="搜索收藏"
            placeholder="搜索标题、笔记或缓存正文"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            className="w-full rounded-lg border border-neutral-300 p-2"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={topic}
              aria-label="按主题筛选"
              onChange={(event) => setTopic(event.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 p-2"
            >
              <option value="">全部主题</option>
              {topics.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} />
              只看星标
            </label>
          </div>
          {error && <p role="alert">{error}</p>}
          {!error && !matches && <p>正在搜索…</p>}
          {matches?.length === 0 && <p>没有符合条件的收藏</p>}
          <ul className="max-h-80 overflow-y-auto">
            {matches?.map((item) => (
              <li key={item.id} className="border-t border-neutral-200 py-2">
                <p className="line-clamp-2 leading-5">
                  {item.favorite && "★ "}
                  {item.snapshot.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <span className="text-neutral-500">{item.visibility === "private" ? "私密" : "公开"}</span>
                  <a href={item.snapshot.url} target="_blank" rel="noopener noreferrer">
                    原文 ↗
                  </a>
                  {item.cached && (
                    <Link href={`/admin/references/${item.id}/reader`} target="_blank" rel="noopener noreferrer">
                      阅读缓存 ↗
                    </Link>
                  )}
                  <button
                    type="button"
                    className="font-medium text-accent underline underline-offset-4"
                    onClick={() => insert(item.snapshot)}
                  >
                    插入引用
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

export function EditorLinks({
  postId,
  content,
  cover,
  incoming,
}: {
  postId?: number;
  content: string;
  cover: string | null;
  incoming: LinkedPost[];
}) {
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void inspectEditorContentAction(postId, content, cover)
        .then((result) => {
          if (!cancelled) {
            setInspection(result);
            setError("");
          }
        })
        .catch(() => {
          if (!cancelled) setError("无法检查文章链接和图片，请稍后重试。");
        });
    }, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [postId, content, cover]);

  return (
    <>
      {error && (
        <p role="alert" className="text-xs text-amber-700">
          {error}
        </p>
      )}
      {inspection && inspection.missing.length > 0 && (
        <div role="alert" className="admin-card admin-editor-section text-xs leading-5 text-amber-700">
          <p>找不到 {inspection.missing.length} 张本地图片，请检查正文或封面。</p>
          <ul className="max-h-40 overflow-y-auto break-all">
            {inspection.missing.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </div>
      )}
      {(incoming.length > 0 || Boolean(inspection?.outgoing.length)) && (
        <section className="admin-card admin-editor-section text-xs leading-6">
          {(
            [
              ["引用本文", incoming],
              ["本文引用", inspection?.outgoing ?? []],
            ] as const
          ).map(
            ([label, posts]) =>
              posts.length > 0 && (
                <div key={label}>
                  <h2 className="text-sm font-semibold">
                    {label}（{posts.length}）
                  </h2>
                  {posts.map((post) => (
                    <Link
                      key={post.id}
                      className="block truncate"
                      href={`/admin/posts/${post.id}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {post.title}
                      {post.status === "draft" && " · 草稿"} ↗
                    </Link>
                  ))}
                </div>
              ),
          )}
        </section>
      )}
    </>
  );
}
