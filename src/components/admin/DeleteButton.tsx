"use client";

import { toast } from "sonner";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/actions/posts";

export default function DeleteButton({
  action,
  confirmText = "确定删除？此操作不可恢复。",
}: {
  action: () => Promise<ActionResult>;
  confirmText?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(confirmText)) return;
        startTransition(async () => {
          try {
            const result = await action();
            if (!result.ok) { toast.error(result.error); return; }
            toast.success(result.message || "删除成功");
            router.refresh();
          } catch {
            toast.error("未能确认操作结果，请刷新页面后检查");
          }
        });
      }}
      className="admin-action-link admin-action-link-danger text-sm text-red-600 disabled:opacity-50"
    >
      {pending ? "删除中…" : "删除"}
    </button>
  );
}
