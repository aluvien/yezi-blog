"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, GitBranch, Link2 } from "lucide-react";
import { collectReferenceAction } from "@/lib/actions/references";
import { parseGithubRepositoryRef } from "@/lib/github-repository-url";
import styles from "./ReferenceLibrary.module.css";

export default function AdminReferenceAddButton() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<{ id: number; existing: boolean; warning: string } | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const repository = /^https?:\/\//i.test(url.trim()) ? parseGithubRepositoryRef(url) : null;

  function collect() {
    setError("");
    startTransition(async () => {
      try {
        const response = await collectReferenceAction(url);
        if (!response.ok) {
          setError(response.error);
          return;
        }
        setUrl("");
        setResult(response);
        router.refresh();
      } catch {
        setError("保存失败，请检查连接后重试");
      }
    });
  }

  return (
    <div className={styles.capture}>
      <form onSubmit={event => { event.preventDefault(); collect(); }} className={styles.captureForm}>
        <label className={styles.captureInput}>
          <Link2 size={17} aria-hidden="true" />
          <input
            type="url"
            aria-label="收藏网址"
            placeholder="粘贴网页、公众号或 GitHub 链接"
            value={url}
            autoComplete="off"
            maxLength={2000}
            required
            disabled={pending}
            onChange={event => {
              setUrl(event.target.value);
              setError("");
              setResult(null);
            }}
          />
        </label>
        <button type="submit" disabled={pending || !url.trim()} className="admin-button admin-button-primary">
          <Bookmark size={16} aria-hidden="true" />{pending ? "保存中…" : "收藏"}
        </button>
        <Link className={styles.mobileCapture} href="/admin/capture">手机快捷收藏</Link>
      </form>
      {repository && (
        <p className={styles.captureNotice}>
          <GitBranch size={15} aria-hidden="true" />
          <span>{repository.fullName}</span>
          <Link href={`/admin/life/github?url=${encodeURIComponent(repository.repoUrl)}`}>加入 GitHub 仓库</Link>
        </p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {result && (
        <p role="status" className={styles.captureNotice}>
          {result.existing ? "已收藏过这个网址" : result.warning ? `已私密收藏，${result.warning}` : "已私密收藏，正在解析和缓存正文"}
          <Link href={`/admin/references?id=${result.id}`}>查看收藏</Link>
        </p>
      )}
    </div>
  );
}
