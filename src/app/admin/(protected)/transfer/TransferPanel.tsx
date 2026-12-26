"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import type { Preview } from "@/lib/knowledge/transfer-import";

const endpoint = "/api/admin/knowledge/transfer";
const options = [
  ["bundle", "完整知识包", "含私人内容、关联、归档、图片和博客快照。"],
  ["json", "JSON", "含内嵌附件，适合小型知识库。"],
  ["markdown", "Markdown", "所有笔记合并为一个文本文件。"],
  ["bookmarks", "浏览器书签", "收藏链接和私人备注。"],
];
const labels: Record<string, string> = { new: "新增", duplicate: "重复", conflict: "冲突", snapshot: "私密快照" };
const chunkSize = 8 * 1024 * 1024;

async function send<T>(operation: string, payload: object | Blob) {
  const binary = payload instanceof Blob;
  const response = await fetch(endpoint + "?op=" + operation, {
    method: "POST",
    headers: { "Content-Type": binary ? "application/octet-stream" : "application/json", "x-yezi-csrf": "1" },
    body: binary ? payload : JSON.stringify(payload),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw new Error(value?.error || "请求失败，请检查网络和登录状态。");
  return value as T;
}

export default function TransferPanel() {
  const folder = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [restorePublic, setRestorePublic] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function review(list: FileList | null) {
    if (!list?.length || busy) return;
    const files = [...list].filter((file) => !file.name.startsWith(".") && file.size > 0);
    const size = files.reduce((sum, file) => sum + file.size, 0);
    setBusy(true);
    setRestorePublic(false);
    setError("");
    setStatus("准备上传…");
    let task = "";
    try {
      const parts = files.map((file) => ({ name: file.webkitRelativePath || file.name, size: file.size }));
      task = (await send<{ id: string }>("start", { files: parts })).id;
      let uploaded = 0;
      for (const [index, file] of files.entries()) {
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const chunk = file.slice(offset, offset + chunkSize);
          await send("append&id=" + task + "&index=" + index + "&offset=" + offset, chunk);
          uploaded += chunk.size;
          setStatus("上传中 " + Math.floor((uploaded * 100) / size) + "%");
        }
      }
      setStatus("检查文件与重复记录…");
      const result = await send<{ preview: Preview }>("preview", { id: task });
      setPreview(result.preview);
      setId(task);
      setStatus("");
    } catch (cause) {
      if (task) void send("discard", { id: task }).catch(() => {});
      setStatus("");
      setError(cause instanceof Error ? cause.message : "无法读取文件。");
    } finally {
      setBusy(false);
    }
  }

  async function finish(apply: boolean) {
    setError("");
    setBusy(true);
    try {
      if (apply) {
        const { result } = await send<{ result: Preview }>("apply", { id, restorePublic });
        setStatus("已导入 " + result.added + " 条资料，保留 " + result.snapshots + " 条私密快照。");
      } else {
        await send("discard", { id });
        setStatus("");
      }
      setPreview(undefined);
      setId("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导入失败。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="admin-card flex flex-col gap-4 p-5">
        <h2 className="font-medium">导入</h2>
        <p className="text-sm">
          支持 Markdown 文件或文件夹、浏览器 HTML 书签、本站 JSON 和完整知识包。单次最多 512
          MB。导入前可预览，已有内容会跳过。
        </p>
        {!preview ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="admin-button admin-button-primary cursor-pointer focus-within:outline">
              选择文件
              <input
                aria-label="选择文件"
                className="sr-only"
                type="file"
                accept=".md,.markdown,.htm,.html,.json,.tar.gz,.tgz"
                multiple
                disabled={busy}
                onChange={(event) => {
                  void review(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
            <button
              className="admin-button admin-button-secondary"
              type="button"
              disabled={busy}
              onClick={() => folder.current?.click()}
            >
              选择文件夹
            </button>
            <input
              ref={folder}
              aria-label="选择 Markdown 文件夹"
              type="file"
              multiple
              className="hidden"
              disabled={busy}
              {...{ webkitdirectory: "" }}
              onChange={(event) => {
                void review(event.target.files);
                event.target.value = "";
              }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <h3 className="font-medium">导入预览</h3>
            <p className="text-sm">
              新增 {preview.added} · 私密快照 {preview.snapshots} · 重复 {preview.duplicates} · 冲突 {preview.conflicts} ·
              无效 {preview.invalid}
            </p>
            <p className="text-sm">
              包内主题 {preview.topics} · 关联 {preview.links} · 附件 {preview.files}
            </p>
            {preview.snapshots > 0 && <p className="text-sm">本机缺少的博客内容会保存为私密笔记，便于日后关联。</p>}
            <ul className="divide-y text-sm">
              {preview.sample.map((row, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-2">
                  <span className="min-w-0 break-words">{row.title}</span>
                  <span className="shrink-0">{labels[row.status]}</span>
                </li>
              ))}
            </ul>
            {preview.warnings.map((message, i) => (
              <p key={i} className="break-words text-sm">
                {message}
              </p>
            ))}
            <p className="text-sm">新增内容默认私密。预览保留 30 分钟。</p>
            {(preview.publicCount > 0 || preview.publicTopics > 0) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={restorePublic}
                  disabled={busy}
                  onChange={(event) => setRestorePublic(event.target.checked)}
                />
                同时恢复包内公开状态，包括 {preview.publicCount} 条新增内容和 {preview.publicTopics} 个主题
              </label>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="admin-button admin-button-primary"
                disabled={busy}
                onClick={() => finish(true)}
              >
                {busy ? "处理中…" : restorePublic ? "确认导入并公开" : "确认私密导入"}
              </button>
              <button
                type="button"
                className="admin-button admin-button-secondary"
                disabled={busy}
                onClick={() => finish(false)}
              >
                取消
              </button>
            </div>
          </div>
        )}
        {status && (
          <p role="status" className="text-sm">
            {status}{" "}
            {!busy && (
              <Link className="admin-link" href="/admin/knowledge">
                查看知识库
              </Link>
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
      </section>
      <section className="admin-card flex flex-col gap-3 p-5">
        <h2 className="font-medium">导出</h2>
        <p className="text-sm">导出文件含私人内容，下载后请妥善保存。需要迁移网站设置和登录凭证时，请使用完整备份。</p>
        {options.map(([value, label, hint]) => (
          <div className="flex flex-wrap items-center gap-3 border-t pt-3" key={value}>
            <div className="min-w-0 flex-1">
              <h3 className="font-medium">{label}</h3>
              <p className="text-sm">{hint}</p>
            </div>
            <a
              className="admin-button admin-button-secondary"
              href={endpoint + "?format=" + value}
              download
              aria-label={"下载" + label}
            >
              下载
            </a>
          </div>
        ))}
      </section>
    </>
  );
}
