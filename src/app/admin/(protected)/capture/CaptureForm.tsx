"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Bookmark, Check, GitBranch, Link2, X } from "lucide-react";
import { registerGithubRepositoryAction } from "@/lib/actions/github-repositories";
import { collectReferenceAction } from "@/lib/actions/references";
import { CAPTURE_PATH, readCaptureFragment, validateCaptureLink } from "@/lib/capture-link";
import styles from "./capture.module.css";

type SavedLink = { message: string; href: string; label: string };

export default function CaptureForm() {
  const [url, setUrl] = useState("");
  const [prefix, setPrefix] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"reference" | "repository" | null>(null);
  const [saved, setSaved] = useState<SavedLink | null>(null);
  const link = validateCaptureLink(url);
  const repository = link.ok ? link.repository : null;

  useEffect(() => {
    const read = () => {
      const fragment = readCaptureFragment(window.location.hash);
      if (!fragment) return;
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setUrl(fragment.ok ? fragment.url : "");
      setError(fragment.ok ? "" : fragment.error);
      setSaved(null);
    };
    const timer = window.setTimeout(() => {
      setPrefix(`${window.location.origin}${CAPTURE_PATH}#url=`);
      read();
    }, 0);
    window.addEventListener("hashchange", read);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", read);
    };
  }, []);

  function changeUrl(value: string) {
    setUrl(value);
    setError("");
    setSaved(null);
  }

  async function save(kind: "reference" | "repository") {
    if (pending) return;
    if (!link.ok) {
      setError(link.error);
      return;
    }
    if (
      kind === "repository" &&
      (!repository || !window.confirm(`仓库 ${repository.fullName} 可能在网站公开展示。确认这是公开项目并加入仓库？`))
    )
      return;
    setPending(kind);
    setError("");
    try {
      if (kind === "repository" && repository) {
        const result = await registerGithubRepositoryAction(repository.repoUrl);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const synced = (result.data as { sync?: boolean } | undefined)?.sync;
        setSaved({
          message: synced ? "已加入 GitHub 仓库" : "已加入仓库，信息同步失败，可在仓库管理中重试。",
          href: "/admin/life/github",
          label: "查看仓库",
        });
      } else {
        const result = await collectReferenceAction(link.url);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setSaved({
          message: result.existing ? "这个链接已收藏" : `已私密收藏，${result.warning || "正在解析网页"}`,
          href: `/admin/references?id=${result.id}`,
          label: "查看收藏",
        });
      }
      setUrl("");
    } catch {
      setError("保存失败，请检查网络和登录状态后重试。");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void save("reference");
        }}
      >
        <label htmlFor="capture-link">网页链接</label>
        <div className={styles.field}>
          <Link2 size={18} aria-hidden="true" />
          <input
            id="capture-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={2000}
            placeholder="粘贴链接，或从分享菜单打开"
            value={url}
            disabled={Boolean(pending)}
            onChange={(event) => changeUrl(event.target.value)}
          />
          {url && (
            <button type="button" aria-label="清空链接" disabled={Boolean(pending)} onClick={() => changeUrl("")}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        <p className={styles.hint}>确认链接后再保存。新收藏仅自己可见。</p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {saved && (
          <div className={styles.result} role="status">
            <Check size={18} aria-hidden="true" />
            <span>{saved.message}</span>
            <Link href={saved.href}>{saved.label}</Link>
          </div>
        )}
        <button className="admin-button admin-button-primary" type="submit" disabled={Boolean(pending) || !url.trim()}>
          <Bookmark size={17} aria-hidden="true" />
          {pending === "reference" ? "正在保存…" : "保存到收藏"}
        </button>
        {repository && (
          <div className={styles.repository}>
            <p>
              <GitBranch size={16} aria-hidden="true" />
              {repository.fullName}
            </p>
            <span>公开仓库可在网站展示。</span>
            <button
              type="button"
              className="admin-button admin-button-secondary"
              disabled={Boolean(pending)}
              onClick={() => void save("repository")}
            >
              {pending === "repository" ? "正在登记…" : "加入 GitHub 仓库"}
            </button>
          </div>
        )}
      </form>
      <details className={styles.instructions}>
        <summary>在 iPhone 分享菜单中添加快捷收藏</summary>
        <ol>
          <li>在「快捷指令」中新建指令，开启「在共享表单中显示」，接收类型选「URL」。</li>
          <li>添加「URL 编码」操作，输入选「快捷指令输入」。</li>
          <li>
            添加「文本」操作，输入下面的地址，并在末尾插入上一步的「已编码的 URL」变量。
            <code>{prefix || `${CAPTURE_PATH}#url=`}</code>
          </li>
          <li>添加「打开 URL」操作，输入选上一步的文本。使用时在网页分享菜单中运行指令，核对链接后点击保存。</li>
        </ol>
        <p>首次使用请先在 Safari 登录后台。若登录后链接为空，可重新分享或手动粘贴。</p>
      </details>
    </>
  );
}
