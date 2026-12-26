"use client";

import Link from "next/link";
import { useState } from "react";
import { checkSavedLinks } from "@/lib/actions/link-health";

export default function LinkHealth() {
  const [page, setPage] = useState<Awaited<ReturnType<typeof checkSavedLinks>>>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function check() {
    setBusy(true);
    setFailed(false);
    try {
      setPage(await checkSavedLinks(page?.next ?? null));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card p-5">
      <h2 className="font-medium">原文链接</h2>
      <p className="my-2 text-sm">从最新收藏开始，每次由服务器访问最多 5 个原文链接。结果仅供核对，不会修改收藏。</p>
      <button type="button" className="admin-action-link" disabled={busy} onClick={check}>
        {busy ? "检查中…" : !page ? "检查原文" : page.next ? "检查下 5 条" : "从头检查"}
      </button>
      <div role="status">
        {failed && <p>检查失败，请重试。</p>}
        {page && !page.items.length && <p>暂无收藏</p>}
        {page?.items.map((item) => (
          <p className="mt-2 break-all text-sm" key={item.id}>
            {item.status} ·{" "}
            <Link className="admin-link" href={`/admin/references?id=${item.id}`}>
              {item.title}
            </Link>
          </p>
        ))}
      </div>
    </section>
  );
}
