"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { editReferenceAction, retryReferenceParseAction } from "@/lib/actions/references";
import styles from "./Reader.module.css";

export default function ReaderDetails({
  reference,
  topics,
  attached,
}: {
  reference: {
    id: number;
    note: string;
    category: string;
    tags: string;
    recommendation: string;
    visibility: "private" | "public";
  };
  topics: Array<{ id: number; name: string }>;
  attached: number[];
}) {
  const router = useRouter();
  let parsed: string[] = [];
  try {
    const data = JSON.parse(reference.tags);
    if (Array.isArray(data)) parsed = data.filter((v): v is string => typeof v === "string");
  } catch {}
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save(form: FormData) {
    if (busy) return;
    const visibility = String(form.get("visibility")) as "private" | "public";
    if (
      visibility === "public" &&
      reference.visibility !== "public" &&
      !window.confirm("公开收藏卡片？原文缓存、私人备注和批注仍仅自己可见。")
    )
      return;
    setBusy(true);
    try {
      const result = await editReferenceAction(reference.id, {
        note: String(form.get("note") || ""),
        category: String(form.get("category") || ""),
        tags: String(form.get("tags") || ""),
        recommendation: String(form.get("recommendation") || ""),
        visibility,
        topicIds: form.getAll("topic").map(Number),
      });
      if (result.ok) {
        setMessage("已保存");
        router.refresh();
      } else setMessage(result.error);
    } catch {
      setMessage("保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  async function retry() {
    setBusy(true);
    try {
      const result = await retryReferenceParseAction(reference.id);
      setMessage(result.ok ? "已提交，请稍后刷新。" : result.error);
    } catch {
      setMessage("提交失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={styles.details}>
      <summary>收藏详情与整理</summary>
      <form action={save} className={styles.form}>
        <label>
          私人备注
          <textarea name="note" defaultValue={reference.note} maxLength={2000} />
        </label>
        <label>
          推荐理由
          <textarea name="recommendation" defaultValue={reference.recommendation} />
        </label>
        <label>
          分类
          <input name="category" defaultValue={reference.category} />
        </label>
        <label>
          标签（逗号分隔）
          <input name="tags" defaultValue={parsed.join(", ")} />
        </label>
        <label>
          收藏可见性
          <select name="visibility" defaultValue={reference.visibility}>
            <option value="private">仅自己</option>
            <option value="public">公开收藏卡片</option>
          </select>
        </label>
        {topics.length > 0 && (
          <fieldset>
            <legend>所属主题</legend>
            {topics.map((t) => (
              <label key={t.id}>
                <input type="checkbox" name="topic" value={t.id} defaultChecked={attached.includes(t.id)} />
                {t.name}
              </label>
            ))}
          </fieldset>
        )}
        <div className={styles.actions}>
          <button type="submit" disabled={busy}>
            保存修改
          </button>
          <button type="button" disabled={busy} onClick={() => void retry()}>
            重新缓存正文
          </button>
        </div>
        <p role="status">{message}</p>
      </form>
    </details>
  );
}
