"use client";

import { useEffect, useRef, useState } from "react";
import { readEditorHistoryAction, saveEditorDraftAction } from "@/lib/actions/editor";
import type { EditorScope, Revision } from "@/lib/admin/editor-history";
import type { PostEditorDraft } from "@/lib/editor-draft";

export default function PostHistory({
  scope,
  initial,
  value,
  enabled,
  restore,
}: {
  scope: EditorScope;
  initial: Revision[];
  value: PostEditorDraft;
  enabled: boolean;
  restore: (value: PostEditorDraft) => void;
}) {
  const [revisions, setRevisions] = useState(initial);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const latest = useRef(initial[0]?.id ?? 0);
  const saved = useRef("");
  const inFlight = useRef<Promise<void> | null>(null);
  const serialized = JSON.stringify(value);
  const { postId, referenceId, origin } = scope;

  useEffect(() => {
    if (!enabled || serialized === saved.current || loading) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      await inFlight.current;
      if (cancelled || serialized === saved.current) return;
      const request = saveEditorDraftAction({ postId, referenceId, origin }, JSON.parse(serialized), latest.current)
        .then((result) => {
          if (!result.ok) {
            setMessage(result.error);
            return;
          }
          latest.current = result.revisions[0].id;
          saved.current = serialized;
          setRevisions(result.revisions);
          setMessage("已自动保存到服务器");
        })
        .catch(() => setMessage("服务器草稿保存失败，请检查连接后重试。"));
      inFlight.current = request;
      await request;
      if (inFlight.current === request) inFlight.current = null;
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, serialized, postId, referenceId, origin, loading]);

  async function recover(revision: Revision) {
    if (!window.confirm("恢复此版本会替换编辑框中的内容，保存后才会更新文章。继续恢复？")) return;
    setLoading(true);
    try {
      await inFlight.current;
      const result = await readEditorHistoryAction(scope, revision.id);
      if (!result) {
        setMessage("该版本已过期，请刷新页面后再试。");
        return;
      }
      latest.current = result.revisions[0].id;
      setRevisions(result.revisions);
      saved.current = revision.id === latest.current ? JSON.stringify(result.value) : "";
      restore(result.value);
      setMessage("已恢复至编辑框，请核对后保存。");
    } catch {
      setMessage("版本读取失败，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="text-xs leading-6 text-neutral-500">
      <p aria-live="polite">
        {message ||
          (revisions[0] && !revisions[0].committed
            ? "发现服务器草稿，可在历史版本中恢复。"
            : enabled
              ? "正在等待自动保存…"
              : "")}
      </p>
      {revisions.length > 0 && (
        <details open={!initial[0]?.committed && initial.length > 0}>
          <summary className="cursor-pointer font-medium">历史版本（{revisions.length}）</summary>
          <ul className="mt-1 max-h-56 overflow-y-auto">
            {revisions.map((revision) => (
              <li key={revision.id} className="flex items-center justify-between gap-2 border-t border-neutral-200 py-1">
                <span className="min-w-0 truncate" title={revision.title}>
                  {revision.committed ? "手动保存" : "自动保存"} · {new Date(revision.savedAt).toLocaleString("zh-CN")}
                  {revision.title && <> · {revision.title}</>}
                </span>
                <button
                  type="button"
                  className="shrink-0 underline underline-offset-4"
                  disabled={loading}
                  onClick={() => void recover(revision)}
                >
                  恢复
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
