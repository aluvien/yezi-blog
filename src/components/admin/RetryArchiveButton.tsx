"use client";
import { useState } from "react";

export default function RetryArchiveButton({ url }: { url: string }) {
  const [status, setStatus] = useState("");
  return (
    <span>
      <button
        type="button"
        disabled={status === "提交中"}
        onClick={async () => {
          setStatus("提交中");
          try {
            const response = await fetch("/api/admin/article-references/archive", {
              method: "POST",
              headers: { "content-type": "application/json", "x-yezi-csrf": "1" },
              body: JSON.stringify({ url }),
            });
            const data = await response.json();
            setStatus(response.ok ? "已提交，请稍后刷新查看" : data.error || "提交失败");
          } catch {
            setStatus("提交失败，请重试");
          }
        }}
        className="admin-action-link"
      >
        重试
      </button>{" "}
      <span role="status">{status}</span>
    </span>
  );
}
