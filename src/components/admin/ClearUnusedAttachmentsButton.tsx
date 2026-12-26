"use client";

import { toast } from "sonner";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { clearUnusedAttachmentsAction } from "@/lib/actions/attachments";

export default function ClearUnusedAttachmentsButton({ count }: { count: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending || count === 0}
      onClick={() => {
        if (!window.confirm(`确定清理 ${count} 个未引用附件？文件会移入回收站，可以恢复。`)) return;
        startTransition(async () => {
          try {
            const result = await clearUnusedAttachmentsAction();
            if (!result.ok) { toast.error(result.error); return; }
            toast.success(result.message || "清理完成");
            router.refresh();
          } catch {
            toast.error("未能确认操作结果，请刷新页面后检查");
          }
        });
      }}
      className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {pending ? "清理中…" : `一键清理未引用（${count}）`}
    </button>
  );
}
