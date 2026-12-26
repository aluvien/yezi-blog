"use client";

import { createContext, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Archive, Check, RotateCcw, Star } from "lucide-react";
import { bulkEditReferencesAction, deleteReferenceLibraryManyAction, updateReferenceCollectionAction } from "@/lib/actions/references";
import type { BulkReferenceEdit } from "@/lib/admin/reference-management";
import type { ReferenceLibraryItem } from "@/lib/db/types";
import styles from "./ReferenceLibrary.module.css";

type Topic = { id: number; name: string };
type Selection = { selected: Set<number>; toggle: (id: number) => void; pending: boolean };
const ReferenceSelectionContext = createContext<Selection | null>(null);

export function ReferenceSelectionProvider({ ids, topics, categories, children }: {
  ids: number[];
  topics: Topic[];
  categories: string[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [operation, setOperation] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const visible = useMemo(() => ids.filter(id => selected.has(id)), [ids, selected]);
  const allSelected = ids.length > 0 && visible.length === ids.length;

  function toggle(id: number) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setMessage("");
  }

  function submit(form: FormData) {
    const value = String(form.get("value") ?? "");
    const edit: BulkReferenceEdit | null = operation === "topic" ? { kind: "topic", topicId: Number(value) }
      : operation === "category" ? { kind: "category", category: value }
      : operation === "archive" ? { kind: "archive" }
      : operation === "public" || operation === "private" ? { kind: "visibility", visibility: operation }
      : null;
    if (!visible.length || (!edit && operation !== "delete")) return;
    if (operation === "delete" && !window.confirm(`将选中的 ${visible.length} 条收藏移入回收站？`)) return;
    if (operation === "public" && !window.confirm(`公开选中的 ${visible.length} 条收藏和推荐语？`)) return;
    setMessage("");
    startTransition(async () => {
      try {
        const result = edit ? await bulkEditReferencesAction(visible, edit) : await deleteReferenceLibraryManyAction(visible);
        if (!result.ok) {
          setMessage(result.error);
          return;
        }
        setSelected(new Set());
        setOperation("");
        setMessage(result.message || "已更新");
        router.refresh();
      } catch {
        setMessage("操作失败，请稍后重试");
      }
    });
  }

  return (
    <ReferenceSelectionContext.Provider value={{ selected, toggle, pending }}>
      <div className={styles.bulk}>
        <label>
          <input type="checkbox" checked={allSelected} onChange={() => {
            setSelected(allSelected ? new Set() : new Set(ids));
            setMessage("");
          }} disabled={pending} />
          全选本页
        </label>
        {!!visible.length && (
          <form action={submit}>
            <span>已选 {visible.length} 条</span>
            <select aria-label="批量操作" disabled={pending} value={operation} onChange={event => setOperation(event.target.value)} required>
              <option value="">批量操作</option>
              <option value="topic" disabled={!topics.length}>加入主题</option>
              <option value="category">设置分类</option>
              <option value="archive">归档</option>
              <option value="public">设为公开</option>
              <option value="private">设为私密</option>
              <option value="delete">移入回收站</option>
            </select>
            {operation === "topic" && (
              <select name="value" aria-label="选择主题" required defaultValue="">
                <option value="" disabled>选择主题</option>
                {topics.map(topic => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
              </select>
            )}
            {operation === "category" && (
              <select name="value" aria-label="选择分类" defaultValue="">
                <option value="">未分类</option>
                {categories.map(category => <option key={category} value={category}>{category}</option>)}
              </select>
            )}
            <button type="submit" className="admin-button admin-button-secondary" disabled={pending || !operation}>{pending ? "处理中…" : "应用"}</button>
            <button type="button" onClick={() => setSelected(new Set())} disabled={pending}>取消选择</button>
          </form>
        )}
        {message && <span role="status">{message}</span>}
      </div>
      {children}
    </ReferenceSelectionContext.Provider>
  );
}

export function ReferenceSelectionCheckbox({ id, title }: { id: number; title: string }) {
  const context = useContext(ReferenceSelectionContext);
  if (!context) throw new Error("Missing ReferenceSelectionProvider");
  return (
    <label className={styles.check}>
      <input aria-label={`选择 ${title}`} type="checkbox" checked={context.selected.has(id)} disabled={context.pending} onChange={() => context.toggle(id)} />
    </label>
  );
}

export function ReferenceRowActions({ id, status, favorite }: Pick<ReferenceLibraryItem, "id" | "status" | "favorite">) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const marked = favorite === 1;
  const read = status === "read";
  const archived = status === "archived";
  const readLabel = read ? "标为待读" : "标为已读";
  const archiveLabel = archived ? "取消归档" : "归档";
  const favoriteLabel = marked ? "取消星标" : "加星标";

  function update(data: { favorite?: boolean; status?: string }) {
    setError("");
    startTransition(async () => {
      try {
        const result = await updateReferenceCollectionAction(id, data);
        if (result.ok) router.refresh();
        else setError(result.error);
      } catch {
        setError("更新失败，请重试");
      }
    });
  }

  return (
    <div className={styles.rowActions}>
      <button type="button" aria-pressed={marked} aria-label={favoriteLabel} title={favoriteLabel} disabled={pending} onClick={() => update({ favorite: !marked })}>
        <Star size={17} fill={marked ? "currentColor" : "none"} aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={read} aria-label={readLabel} title={readLabel} disabled={pending} onClick={() => update({ status: read ? "inbox" : "read" })}>
        <Check size={17} aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={archived} aria-label={archiveLabel} title={archiveLabel} disabled={pending} onClick={() => update({ status: archived ? "inbox" : "archived" })}>
        {archived ? <RotateCcw size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
      </button>
      {error && <span role="alert" className={styles.error}>{error}</span>}
    </div>
  );
}

export function PendingReferenceRefresh({ ids }: { ids: number[] }) {
  const router = useRouter();
  const pending = ids.join(",");
  useEffect(() => {
    if (!pending) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
      if (++attempts >= 48) window.clearInterval(timer);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pending, router]);
  return null;
}
