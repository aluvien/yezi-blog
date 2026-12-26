"use client";
import { useState, useTransition } from "react";
import { findLinks, changeConnection } from "@/lib/knowledge/note-actions";
import styles from "./Connections.module.css";

export default function LinkPicker({ uuid, remove }: { uuid: string; remove?: string }) {
  const [busy, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [results, setResults] = useState<{ uuid: string; title: string }[]>([]);
  function link(target: string) {
    start(async () => {
      const error = await changeConnection(uuid, target, !!remove);
      setMessage(error || "");
      if (!error) {
        setOpen(false);
        setResults([]);
      }
    });
  }
  return (
    <div>
      <button type="button" disabled={busy} onClick={() => (remove ? link(remove) : setOpen(!open))}>
        {remove ? "解除" : open ? "取消" : "＋ 添加关联"}
      </button>
      {open && (
        <form
          className={styles.picker}
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get("q") || "");
            start(async () => {
              const items = (await findLinks(q)).filter((i) => i.uuid !== uuid);
              setResults(items);
              setMessage(items.length ? "" : "没有其他匹配内容");
            });
          }}
        >
          <input name="q" aria-label="查找关联内容" placeholder="输入关键词" />
          <button disabled={busy}>搜索</button>
          {results.map((i) => (
            <button type="button" key={i.uuid} disabled={busy} onClick={() => link(i.uuid)}>
              {i.title}
            </button>
          ))}
        </form>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
