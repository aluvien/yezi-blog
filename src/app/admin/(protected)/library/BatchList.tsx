"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateKnowledgeBatchAction } from "@/lib/knowledge/admin-actions";
import type { KnowledgeItem } from "@/lib/knowledge/types";

type Topic = { id: number; name: string };
export default function BatchList({
  items,
  topics,
  labels,
  display = false,
}: {
  items: KnowledgeItem[];
  topics: Topic[];
  labels: Record<KnowledgeItem["type"], string>;
  display?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  const onlyReferences =
    selected.length > 0 && selected.every((id) => items.some((item) => item.uuid === id && item.type === "reference"));
  function apply(operation: string, value: number, ids = selected) {
    if (!ids.length) {
      setMessage("请先选择资料。");
      return;
    }
    const confirmed =
      operation !== "reference-visibility" || value === 0 || window.confirm("所选收藏将对所有访客公开，确认继续？");
    if (!confirmed) return;
    start(async () => {
      const result = await updateKnowledgeBatchAction(ids, operation, value, confirmed);
      setMessage(result.ok ? "已保存" : result.error || "操作失败");
      if (result.ok) {
        setSelected([]);
        router.refresh();
      }
    });
  }
  return (
    <div className="admin-card p-4">
      {!display && (
        <div className="admin-batch-actions">
          <label>
            <input
              type="checkbox"
              checked={items.length > 0 && selected.length === items.length}
              onChange={(e) => setSelected(e.target.checked ? items.map((x) => x.uuid) : [])}
            />{" "}
            选择本页
          </label>
          <select aria-label="选择主题" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">选择主题</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button disabled={busy || !topic} onClick={() => apply("topic", Number(topic))}>
            加入主题
          </button>
          <button disabled={busy} onClick={() => apply("starred", 1)}>
            星标
          </button>
          <button disabled={busy} onClick={() => apply("inbox", 0)}>
            完成整理
          </button>
          <button disabled={busy} onClick={() => apply("archived", 1)}>
            归档
          </button>
          <button disabled={busy || !onlyReferences} onClick={() => apply("reference-visibility", 1)}>
            公开收藏
          </button>
          <button disabled={busy || !onlyReferences} onClick={() => apply("reference-visibility", 0)}>
            收藏转私密
          </button>
        </div>
      )}
      <p role="status">{message}</p>
      <ul className="admin-knowledge-list">
        {items.map((item) => (
          <li key={item.uuid}>
            {!display && (
              <input
                type="checkbox"
                aria-label={`选择 ${item.title}`}
                checked={selected.includes(item.uuid)}
                onChange={(e) =>
                  setSelected((s) => (e.target.checked ? [...s, item.uuid] : s.filter((id) => id !== item.uuid)))
                }
              />
            )}
            <span className="admin-knowledge-list-title">
              <Link href={`/admin/knowledge?item=${encodeURIComponent(item.uuid)}`}>{item.title || "无标题"}</Link>
              <small>
                {labels[item.type]} · {item.public ? "公开" : "私密"}
              </small>
            </span>
            {display && !!item.public && (
              <>
                {(item.type === "post" || item.type === "moment") && (
                  <button disabled={busy} onClick={() => apply("in_life", item.included ? 0 : 1, [item.uuid])}>
                    {item.included ? "取消手动收录" : "加入小记"}
                  </button>
                )}
                <label>
                  精选{" "}
                  <select
                    aria-label={`${item.title}精选位置`}
                    defaultValue=""
                    disabled={busy}
                    onChange={(e) => {
                      if (e.target.value !== "") apply("featured", Number(e.target.value), [item.uuid]);
                      e.target.value = "";
                    }}
                  >
                    <option value="">设置位置</option>
                    <option value="1">第 1 位</option>
                    <option value="2">第 2 位</option>
                    <option value="3">第 3 位</option>
                    <option value="0">取消精选</option>
                  </select>
                </label>
              </>
            )}
          </li>
        ))}
      </ul>
      {!items.length && <p>暂无匹配资料。</p>}
    </div>
  );
}
