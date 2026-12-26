"use client";

import { useEffect, useRef, useState } from "react";
import { addAnnotationAction, removeAnnotationAction, saveReadingProgressAction, updateAnnotationAction, relocateAnnotationAction } from "@/lib/actions/reading";
import type { Annotation, readingState } from "@/lib/admin/reading";
import styles from "./ReadingNotebook.module.css";

type Excerpt = Pick<Annotation, "quote" | "start">;

function textRange(root: HTMLElement, excerpt: Excerpt) {
  if (root.textContent?.slice(excerpt.start, excerpt.start + excerpt.quote.length) !== excerpt.quote) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = offset + (node.textContent?.length ?? 0);
    if (offset <= excerpt.start && excerpt.start < end) range.setStart(node, excerpt.start - offset);
    const finish = excerpt.start + excerpt.quote.length;
    if (offset < finish && finish <= end) {
      range.setEnd(node, finish - offset);
      return range;
    }
    offset = end;
  }
  return null;
}

export default function ReadingNotebook({
  referenceId,
  contentHash,
  initial,
  html,
  initialAnnotationId,
}: {
  referenceId: number;
  contentHash: string;
  initial: ReturnType<typeof readingState>;
  html: string;
  initialAnnotationId?: number;
}) {
  const body = useRef<HTMLDivElement>(null);
  const suppressSelection = useRef(false);
  const locatedAnnotation = useRef<number | undefined>(undefined);
  const [annotations, setAnnotations] = useState(initial.annotations);
  const [selection, setSelection] = useState<Excerpt | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(initial.position?.progress ?? 0);
  const [expanded, setExpanded] = useState(!!initialAnnotationId);
  const [editing, setEditing] = useState<number | null>(null);
  const [editNote, setEditNote] = useState("");
  const [relocating, setRelocating] = useState<number | null>(null);

  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const scroll = root.closest<HTMLElement>(".admin-workspace-scroll") ?? document.documentElement;
    const key = `yezi:reader:${referenceId}:${contentHash}`;
    const inset = 110;
    const distance = () => Math.max(1, root.offsetHeight - scroll.clientHeight + inset);
    let position = initial.position?.progress ?? 0;
    try {
      const local = JSON.parse(localStorage.getItem(key) ?? "null");
      if (local && local.updatedAt > (initial.position?.updatedAt ?? "") && local.progress >= 0 && local.progress <= 1) {
        position = local.progress;
      }
    } catch {
      /* 浏览器禁用存储时仍能从服务器恢复。 */
    }
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      const top = root.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      const next = Math.max(0, Math.min(1, (inset - top) / distance()));
      if (next === position) return;
      position = next;
      setProgress(position);
      try {
        localStorage.setItem(key, JSON.stringify({ progress: position, updatedAt: new Date().toISOString() }));
      } catch {
        /* 服务端仍保留进度。 */
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        void saveReadingProgressAction(referenceId, contentHash, position)
          .then((ok) => {
            if (!ok) setMessage("阅读缓存已更新，请刷新页面。");
          })
          .catch(() => setMessage("进度已保留在本设备，服务器同步失败。"));
      }, 1000);
    };
    const frame = requestAnimationFrame(() => {
      if (position > 0) {
        scroll.scrollTop +=
          root.getBoundingClientRect().top - scroll.getBoundingClientRect().top - inset + position * distance();
        setProgress(position);
      }
      scroll.addEventListener("scroll", onScroll, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      scroll.removeEventListener("scroll", onScroll);
    };
  }, [referenceId, contentHash, initial.position]);

  useEffect(() => {
    const root = body.current;
    if (!root) return;
    const select = () => {
      if (suppressSelection.current) return;
      const selected = window.getSelection();
      if (!selected || selected.isCollapsed || !selected.rangeCount) return;
      const range = selected.getRangeAt(0);
      if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
      const quote = range.toString();
      if (!quote.trim()) return;
      if (quote.length > 2000) {
        setMessage("一次最多划线 2000 个字符。");
        return;
      }
      const prefix = range.cloneRange();
      prefix.selectNodeContents(root);
      prefix.setEnd(range.startContainer, range.startOffset);
      setSelection({ quote, start: prefix.toString().length });
      setMessage("");
    };
    document.addEventListener("selectionchange", select);
    // A reader can select the server-rendered text before this listener mounts.
    select();
    return () => document.removeEventListener("selectionchange", select);
  }, []);

  useEffect(() => {
    if (!body.current || !CSS.highlights || typeof Highlight === "undefined") return;
    const highlight = new Highlight();
    for (const annotation of annotations) {
      if (annotation.contentHash !== contentHash) continue;
      const range = textRange(body.current, annotation);
      if (range) highlight.add(range);
    }
    CSS.highlights.set("reader-notes", highlight);
    return () => {
      CSS.highlights.delete("reader-notes");
    };
  }, [annotations, contentHash, html]);

  async function save() {
    if (!selection || busy) return;
    setBusy(true);
    try {
      const annotation = await addAnnotationAction(referenceId, { ...selection, note, contentHash });
      if (!annotation) {
        setMessage("保存失败，请检查选中文字或刷新阅读缓存。");
        return;
      }
      setAnnotations((current) => [annotation, ...current]);
      setSelection(null);
      setNote("");
      setMessage("已保存划线");
      window.getSelection()?.removeAllRanges();
    } catch {
      setMessage("批注保存失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (busy || !window.confirm("删除这条划线和批注？")) return;
    setBusy(true);
    try {
      if (await removeAnnotationAction(referenceId, id))
        setAnnotations((current) => current.filter((item) => item.id !== id));
      else setMessage("删除失败，请刷新页面后重试。");
    } catch {
      setMessage("删除失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function update(id: number) {
    if (busy) return;
    setBusy(true);
    try {
      if (await updateAnnotationAction(referenceId, id, editNote)) {
        setAnnotations((current) => current.map((item) => item.id === id ? { ...item, note: editNote.trim() } : item));
        setEditing(null);
        setMessage("批注已保存");
      } else setMessage("保存失败，请刷新页面后重试。");
    } catch {
      setMessage("保存失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  async function relocate() {
    if (!selection || !relocating || busy) return;
    setBusy(true);
    try {
      if (await relocateAnnotationAction(referenceId, relocating, contentHash, selection.start, selection.quote)) {
        setAnnotations((current) => current.map((item) => item.id === relocating ? { ...item, ...selection, contentHash } : item));
        setRelocating(null);
        setSelection(null);
        setMessage("已关联到当前正文");
        window.getSelection()?.removeAllRanges();
      } else setMessage("关联失败，请刷新页面后重试。");
    } catch {
      setMessage("关联失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  function jump(annotation: Annotation) {
    const range = body.current && textRange(body.current, annotation);
    if (!range || annotation.contentHash !== contentHash) {
      setMessage("正文已更新，这条划线来自旧版缓存。");
      return;
    }
    setExpanded(false);
    const scroll = body.current?.closest<HTMLElement>(".admin-workspace-scroll") ?? document.documentElement;
    scroll.scrollTop += range.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 150;
    const selected = window.getSelection();
    suppressSelection.current = true;
    selected?.removeAllRanges();
    selected?.addRange(range);
    window.setTimeout(() => { suppressSelection.current = false; }, 200);
    setSelection(null);
    setNote("");
    setMessage("");
  }

  useEffect(() => {
    if (!initialAnnotationId || locatedAnnotation.current === initialAnnotationId || !body.current) return;
    const annotation = annotations.find((item) => item.id === initialAnnotationId);
    if (!annotation) return;
    locatedAnnotation.current = initialAnnotationId;
    if (annotation.contentHash !== contentHash) {
      return;
    }
    const range = textRange(body.current, annotation);
    if (!range) return;
    const frame = requestAnimationFrame(() => {
      range.startContainer.parentElement?.scrollIntoView({ block: "center" });
      suppressSelection.current = true;
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      window.setTimeout(() => { suppressSelection.current = false; }, 200);
    });
    return () => cancelAnimationFrame(frame);
  }, [initialAnnotationId, contentHash, annotations]);

  return (
    <>
      <section className={styles.toolbar} aria-label="阅读笔记">
        <div className="flex items-center justify-between gap-3">
          <span>阅读进度 {Math.round(progress * 100)}%</span>
          <button className="font-medium" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            划线与批注（{annotations.length}）
          </button>
        </div>
        {message && (
          <p role="status" className="mt-1">
            {message}
          </p>
        )}
        {expanded && (
          <div className="mt-2 max-h-60 overflow-y-auto">
            {!annotations.length && <p>选中正文中的文字即可划线或添加批注。</p>}
            {annotations.map((item) => (
              <div key={item.id} className="border-t border-neutral-200 py-2">
                <button type="button" className="block w-full text-left leading-5" onClick={() => jump(item)}>
                  {item.quote}
                </button>
                {editing === item.id ? (
                  <div>
                    <textarea aria-label="编辑批注" maxLength={2000} value={editNote} onChange={(event) => setEditNote(event.target.value)} />
                    <button type="button" disabled={busy} onClick={() => void update(item.id)}>保存修改</button>
                    <button type="button" onClick={() => setEditing(null)}>取消编辑</button>
                  </div>
                ) : item.note && <p className="mt-1 whitespace-pre-wrap">{item.note}</p>}
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span>{item.contentHash !== contentHash ? "旧版缓存" : "点击原文定位"}</span>
                  <button type="button" disabled={busy} onClick={() => { setEditing(item.id); setEditNote(item.note); }}>编辑</button>
                  {item.contentHash !== contentHash && <button type="button" disabled={busy} onClick={() => {
                    setRelocating(item.id); setExpanded(false); setMessage("请在当前正文中选中对应文字，然后确认关联。");
                  }}>重新关联</button>}
                  <button type="button" disabled={busy} onClick={() => void remove(item.id)}>
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <div
        ref={body}
        className={`article-reference-reader-content mt-7 ${styles.reader}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {selection && (
        <aside className={styles.composer} aria-label="添加批注">
          <p className="line-clamp-2">{selection.quote}</p>
          {relocating ? (
            <div className="mt-2 flex justify-end gap-3">
              <button type="button" onClick={() => { setSelection(null); setRelocating(null); }}>取消关联</button>
              <button type="button" disabled={busy} onClick={() => void relocate()}>确认关联</button>
            </div>
          ) : <>
          <textarea
            className="mt-2 w-full rounded-lg border px-2 py-1"
            placeholder="写下批注（可选）"
            aria-label="批注"
            maxLength={2000}
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="mt-2 flex justify-end gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSelection(null);
                setNote("");
              }}
            >
              取消
            </button>
            <button className="admin-button admin-button-primary" type="button" disabled={busy} onClick={() => void save()}>
              {note.trim() ? "保存批注" : "保存划线"}
            </button>
          </div>
          </>}
        </aside>
      )}
    </>
  );
}
