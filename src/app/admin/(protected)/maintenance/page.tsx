import Link from "next/link";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import LinkHealth from "@/components/admin/LinkHealth";
import RetryArchiveButton from "@/components/admin/RetryArchiveButton";
import { db } from "@/lib/db/core";

export const dynamic = "force-dynamic";
const size = (bytes: number) =>
  bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + " GB" : (bytes / 1024 ** 2).toFixed(2) + " MB";
export default function MaintenancePage() {
  const storage = db
    .prepare(
      `SELECT
    (SELECT page_count FROM pragma_page_count)*(SELECT page_size FROM pragma_page_size) AS databaseBytes,
    (SELECT coalesce(sum(size),0) FROM attachments WHERE mime_type LIKE 'image/%') AS images,
    (SELECT coalesce(sum(length(CAST(reader_text AS BLOB))),0) FROM article_reference_archives) AS textBytes,
    (SELECT coalesce(sum(bytes),0) FROM qq_music_audio_cache) AS music`,
    )
    .get() as { databaseBytes: number; images: number; textBytes: number; music: number };
  const labels: Record<string, string> = { queued: "排队中", running: "处理中", completed: "已完成", failed: "失败" };
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
  const missingCover = (
    db.prepare("SELECT COUNT(*) AS count FROM reference_library WHERE cover = ''").get() as { count: number }
  ).count;
  const duplicates = db
    .prepare(
      "SELECT url, COUNT(*) AS count FROM reference_library GROUP BY url HAVING COUNT(*) > 1 ORDER BY count DESC LIMIT 30",
    )
    .all() as { url: string; count: number }[];
  const jobs = db
    .prepare(
      "SELECT id, url, state, error, updated_at FROM article_reference_archive_jobs ORDER BY updated_at DESC LIMIT 30",
    )
    .all() as { id: string; url: string; state: string; error: string; updated_at: string }[];
  const skipped = (
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM article_reference_archives WHERE json_valid(cache_report) AND COALESCE(json_extract(cache_report, '$.skippedImages'), 0) > 0",
      )
      .get() as { count: number }
  ).count;
  return (
    <div className="admin-page admin-library-tools flex flex-col gap-4">
      <AdminPageHeader
        eyebrow="MAINTENANCE"
        title="维护中心"
        description="按需查看数据概览和收藏健康，导出仅供管理员使用。"
      />
      <section className="admin-card p-5">
        <h2 className="font-medium">数据概览</h2>
        <p>
          文章 {count("posts")} · 絮语 {count("moments")} · 评论 {count("comments")} · 附件 {count("attachments")} · 收藏{" "}
          {count("reference_library")}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["数据库", storage.databaseBytes],
            ["已登记图片", storage.images],
            ["收藏纯文本", storage.textBytes],
            ["音乐缓存", storage.music],
          ].map(([name, bytes]) => (
            <div key={name} className="rounded-lg bg-soft p-3">
              <p className="text-xs">{name}</p>
              <strong>{size(Number(bytes))}</strong>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs">收藏纯文本已包含在数据库内。图片与音乐按登记记录统计，不包含站外图片和未入库文件。</p>
      </section>
      <section className="admin-card p-5">
        <h2 className="font-medium">备份范围</h2>
        <p className="my-2 text-sm">
          数据库备份包含主题、收藏正文、私人备注、草稿和批注。恢复本地附件、归档网页和缓存图片需要完整数据备份。完整备份不包含可重新生成的音乐缓存。
        </p>
        <Link href="/admin/settings/backups" className="admin-link">
          查看备份记录 →
        </Link>
      </section>
      <section className="admin-card p-5">
        <h2 className="font-medium">收藏健康</h2>
        <p>
          缺封面 {missingCover} · 缓存报告含跳过图片 {skipped} · 重复原始网址 {duplicates.length} 组（最多显示 30 组）
        </p>
        {duplicates.map((item) => (
          <p className="break-all text-sm" key={item.url}>
            {item.url}（{item.count}）
          </p>
        ))}
        <Link className="admin-link" href="/admin/references">
          管理收藏
        </Link>
      </section>
      <LinkHealth />
      <section className="admin-card p-5">
        <h2 className="font-medium">最近缓存任务</h2>
        {jobs.length === 0 && <p>暂无任务</p>}
        <ul>
          {jobs.map((job) => (
            <li className="break-all border-t py-2 text-sm" key={job.id}>
              <p className="break-all">{job.url}</p>
              <p>
                {labels[job.state] || job.state} · {job.updated_at.slice(0, 10)} {job.error}
              </p>
              {job.state === "failed" && <RetryArchiveButton url={job.url} />}
            </li>
          ))}
        </ul>
      </section>
      <section className="admin-card p-5">
        <h2 className="font-medium">导出收藏</h2>
        <p className="text-sm">
          包含私人备注，请妥善保管导出的文件。导出按开始时的记录范围分批读取，期间的修改可能反映在文件中，不作为一致性备份。
        </p>
        <div className="flex gap-4">
          {[
            ["json", "JSON"],
            ["markdown", "Markdown"],
            ["html", "浏览器书签"],
          ].map(([format, label]) => (
            <a className="admin-link" key={format} href={`/api/admin/library/export?format=${format}`}>
              {label}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
