"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { excerptToNote } from "@/lib/knowledge/reader-actions";

export default function ReaderExcerptActions({ id }: { id: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  async function create() {
    setBusy(true);
    setError("");
    try {
      const result = await excerptToNote(id);
      if (result.ok) router.push(`/admin/knowledge?item=${encodeURIComponent(result.note.uuid)}`);
      else setError(result.error);
    } catch {
      setError("创建笔记失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span>
      <button type="button" disabled={busy} onClick={() => void create()}>
        {busy ? "创建中…" : "保存为笔记"}
      </button>
      <span role="status">{error}</span>
    </span>
  );
}
