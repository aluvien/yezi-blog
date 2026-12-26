import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { requireAdmin } from "@/lib/auth";
import { isCloudRestoreActive } from "@/lib/cloud-restore-guard";
import { notifyHomeEdit } from "@/lib/home-font-refresh";
import { listTrash, purgeContent, recoverContent } from "@/lib/db/content-trash";
import { topicLabels } from "@/lib/db/topics";

async function act(form: FormData) {
  "use server";
  await requireAdmin();
  if (isCloudRestoreActive()) redirect("/admin/trash?error=1");
  const id = Number(form.get("id"));
  const remove = form.get("purge") === "yes";
  let success = false;
  try {
    if (remove && form.get("confirm") === "on") success = purgeContent(id);
    else if (!remove) success = recoverContent(id);
  } catch {
    /* A duplicate slug or canonical URL must leave both records intact. */
  }
  if (!success) redirect("/admin/trash?error=1");
  if (!remove) notifyHomeEdit();
  revalidatePath("/", "layout");
  redirect("/admin/trash");
}

export default async function TrashPage({ searchParams }: { searchParams: Promise<{ page?: string; error?: string }> }) {
  const params = await searchParams;
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(params.page)) || 1));
  const rows = listTrash(page);
  return (
    <div className="admin-page admin-library-tools flex flex-col gap-4">
      <AdminPageHeader
        title="内容回收站"
        description="笔记恢复为私密，其他内容沿用原来的公开状态。若发现相同网址或文章地址，当前内容会保留，不会被覆盖。"
        actions={
          <Link href="/admin/attachments" className="admin-button admin-button-secondary">
            附件回收站
          </Link>
        }
      />
      {params.error && <p role="alert">操作未完成。请检查是否存在相同地址、记录已变更或站点正在恢复。</p>}
      {!rows.length && <p className="admin-card admin-empty-state">这里暂无已删除内容。</p>}
      {rows.slice(0, 20).map((row) => (
        <section key={row.id} className="admin-card flex flex-wrap items-center gap-4 p-4 text-sm">
          <div className="min-w-0 flex-1">
            <p className="truncate">{row.title}</p>
            <small>
              {topicLabels[row.type]} · {row.deleted_at.slice(0, 10)}
            </small>
          </div>
          <form action={act}>
            <input type="hidden" name="id" value={row.id} />
            <button className="admin-button admin-button-secondary">恢复</button>
          </form>
          <details>
            <summary className="cursor-pointer">永久删除</summary>
            <form action={act} className="mt-2 flex flex-wrap gap-3">
              <input type="hidden" name="id" value={row.id} />
              <label>
                <input name="confirm" required type="checkbox" /> 此操作不可撤销
              </label>
              <button name="purge" value="yes">
                确认删除
              </button>
            </form>
          </details>
        </section>
      ))}
      <nav className="flex gap-4">
        {page > 1 && <Link href={"/admin/trash?page=" + (page - 1)}>上一页</Link>}
        {rows.length > 20 && <Link href={"/admin/trash?page=" + (page + 1)}>下一页</Link>}
      </nav>
    </div>
  );
}
