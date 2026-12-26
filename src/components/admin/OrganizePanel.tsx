"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { getOrganizeSuggestions, addSelectedToTopic } from "@/lib/admin/organize-actions";

type Item = { id: number; title: string; summary: string };
export default function OrganizePanel({ items, topics }: { items: Item[]; topics: { id: number; name: string }[] }) {
  const [ids, setIds] = useState<number[]>([]);
  const [topic, setTopic] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof getOrganizeSuggestions>> | null>(null);
  const [pending, start] = useTransition();
  function analyze(useModel: boolean) {
    start(async () => {
      try {
        setResult(await getOrganizeSuggestions(ids, useModel));
      } catch {
        setResult({ similar: [], text: "", error: "请求失败，请重试。" });
      }
    });
  }
  return (
    <>
      <div className="admin-card p-5">
        <p className="text-sm">
          每次最多选择 20 条，仅处理本页选中项。AI
          请求只发送这些条目的标题和已有文章摘要到配置的模型服务，不发送私人笔记、网址或全文。模型只能给建议，不能修改数据库。
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <label className="flex gap-2 break-all">
                <input
                  type="checkbox"
                  checked={ids.includes(item.id)}
                  disabled={!ids.includes(item.id) && ids.length >= 20}
                  onChange={(e) =>
                    setIds((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))
                  }
                />
                <span>{item.title || "无标题"}</span>
              </label>
            </li>
          ))}
        </ul>
        {!items.length && <p>没有匹配收藏</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            className="admin-button admin-button-secondary"
            disabled={!ids.length || pending}
            onClick={() => analyze(false)}
          >
            本地相似推荐
          </button>
          <button
            className="admin-button admin-button-secondary"
            disabled={!ids.length || pending}
            onClick={() => analyze(true)}
          >
            {pending ? "处理中…" : "发送标题和摘要获取 AI 建议"}
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <select
            aria-label="选择已有主题"
            className="rounded border p-2"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          >
            <option value="">选择已有主题</option>
            {topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            className="admin-button admin-button-secondary"
            disabled={!ids.length || !topic || pending}
            onClick={() =>
              start(async () => {
                try {
                  const r = await addSelectedToTopic(ids, Number(topic));
                  setNotice(r.error || "已加入主题");
                } catch {
                  setNotice("保存失败，请重试");
                }
              })
            }
          >
            手动加入主题
          </button>
          <Link className="admin-link" href="/admin/references">
            手动编辑收藏及关键词
          </Link>
        </div>
        <p role="status">{notice}</p>
      </div>
      {result && (
        <section className="admin-card p-5">
          <h2 className="font-medium">本地相似条目（最近 1000 条收藏内）</h2>
          {result.similar.length ? (
            <ul>
              {result.similar.map((item) => (
                <li key={item.id}>
                  <Link className="admin-link" href={`/admin/references?id=${item.id}`}>
                    {item.title || "无标题"}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>未找到相似条目。</p>
          )}
          {result.error && <p role="status">{result.error}</p>}
          {result.text && (
            <>
              <h2 className="mt-4 font-medium">AI 建议</h2>
              <p className="whitespace-pre-wrap break-words">{result.text}</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
