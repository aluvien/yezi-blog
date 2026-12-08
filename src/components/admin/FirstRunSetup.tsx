"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, DatabaseBackup, Feather } from "lucide-react";
import { ADMIN_CSRF_HEADER } from "@/lib/client-security";

export default function FirstRunSetup({ defaultName }: { defaultName: string }) {
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/setup", {
        method: "POST",
        headers: { ...ADMIN_CSRF_HEADER, "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        setError(result.error || "设置失败，请重试");
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("连接中断，请重试");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid max-w-4xl gap-4 md:grid-cols-2">
      <form className="admin-card min-w-0 space-y-4 p-5 sm:p-6" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <Feather size={20} className="text-accent" aria-hidden="true" />
        <h2 className="text-lg font-semibold">新建站点</h2>
        <div>
          <label htmlFor="setup-name" className="admin-field-label">站点名称</label>
          <input id="setup-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} required className="mt-2 w-full border px-3 py-2" />
        </div>
        <button type="submit" disabled={pending} className="admin-button admin-button-primary gap-2 px-4">{pending ? "正在保存…" : "开始使用"}<ArrowRight size={15} aria-hidden="true" /></button>
      </form>
      <section className="admin-card min-w-0 space-y-4 p-5 sm:p-6">
        <DatabaseBackup size={20} className="text-accent" aria-hidden="true" />
        <h2 className="text-lg font-semibold">恢复备份</h2>
        <p className="text-sm leading-relaxed text-[var(--admin-muted)]">上传本地完整备份，或连接 WebDAV 找到旧站备份。备份校验通过后，可以先查看将恢复的内容。</p>
        <Link href="/admin/settings/backups?tab=cloud#backup-restore-upload" className="admin-button admin-button-secondary gap-2 px-4">前往备份恢复<ArrowRight size={15} aria-hidden="true" /></Link>
      </section>
      {error && <p role="alert" className="text-sm text-red-600 md:col-span-2">{error}</p>}
    </div>
  );
}
