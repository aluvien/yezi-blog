// 附件 DAO + 上传目录磁盘扫描。依赖 settings（站点设置引用判断）。
import fs from "fs";
import path from "path";
import { db, now } from "./core";
import { attachmentSources, attachmentReferences } from "@/lib/attachment-usage";
import { getUploadDir } from "@/lib/uploads";
import type { Attachment, AttachmentWithUsage } from "./types";

export function createAttachment(data: {
  path: string;
  original_name: string;
  mime_type: string;
  size: number;
  post_id?: number | null;
}): Attachment {
  const info = db
    .prepare("INSERT INTO attachments (post_id, path, original_name, mime_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(data.post_id ?? null, data.path, data.original_name, data.mime_type, data.size, now());
  return db.prepare("SELECT * FROM attachments WHERE id = ?").get(Number(info.lastInsertRowid)) as Attachment;
}

export function getAttachment(id: number): Attachment | undefined {
  return db.prepare("SELECT * FROM attachments WHERE id = ?").get(id) as Attachment | undefined;
}

export function getPostAttachments(postId: number): Attachment[] {
  return db
    .prepare("SELECT * FROM attachments WHERE post_id = ? OR path = (SELECT cover FROM posts WHERE id = ?) ORDER BY created_at DESC")
    .all(postId, postId) as Attachment[];
}

/** 文章编辑器图片合集优先复用的已上传图片。只返回已入库附件，避免把磁盘上
 * 尚未建立记录的文件误当成可保存的文章附件；正文仍可通过上传或网址补充图片。 */
export function listImageAttachments(): Attachment[] {
  return db
    .prepare("SELECT * FROM attachments WHERE mime_type LIKE 'image/%' ORDER BY created_at DESC, id DESC")
    .all() as Attachment[];
}

/** Paginated image picker; parameters remain bound and page size is fixed. */
export function listImageAttachmentsPage(page: number, query: string, limit = 40): { items: Attachment[]; hasMore: boolean } {
  const safePage = Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 1;
  const safeLimit = Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 40;
  const term = `%${query.trim().slice(0, 200).replace(/[!%_]/g, "!$&")}%`;
  const rows = db.prepare(`SELECT * FROM attachments WHERE mime_type LIKE 'image/%' AND (original_name LIKE ? ESCAPE '!' OR path LIKE ? ESCAPE '!') ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(term, term, safeLimit + 1, (safePage - 1) * safeLimit) as Attachment[];
  return { items: rows.slice(0, safeLimit), hasMore: rows.length > safeLimit };
}

/** 普通列表只读取附件记录；引用状态未知，必须显式扫描后才可展示清理操作。 */
export function listTrackedAttachmentsPage(page: number, query: string): { items: Array<Attachment & { tracked: true; referenced: null; references: [] }>; hasMore: boolean } {
  const safePage = Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 1;
  const term = `%${query.trim().slice(0, 200).replace(/[!%_]/g, "!$&")}%`;
  const rows = db.prepare(`SELECT * FROM attachments WHERE original_name LIKE ? ESCAPE '!' OR path LIKE ? ESCAPE '!' ORDER BY created_at DESC, id DESC LIMIT 31 OFFSET ?`).all(term, term, (safePage - 1) * 30) as Attachment[];
  return { items: rows.slice(0, 30).map(row => ({ ...row, references: [], referenced: null, tracked: true })), hasMore: rows.length > 30 };
}

export function attachAttachmentsToPost(ids: number[], postId: number): void {
  const uniqueIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 100);
  const transaction = db.transaction(() => {
    // 提交的附件列表是当前文章的完整状态；先解绑已移除项，避免附件管理长期显示旧关联。
    db.prepare("UPDATE attachments SET post_id = NULL WHERE post_id = ?").run(postId);
    if (uniqueIds.length === 0) return;
    const placeholders = uniqueIds.map(() => "?").join(",");
    db.prepare(`UPDATE attachments SET post_id = ? WHERE id IN (${placeholders})`).run(postId, ...uniqueIds);
  });
  transaction();
}

/** 公共封面代理只允许读取已经保存到引用库/文章引用中的远程封面。 */
export function isKnownArticleReferenceCover(coverUrl: string): boolean {
  const value = coverUrl.trim();
  if (!value) return false;
  return Boolean(db.prepare(`
    SELECT 1 FROM reference_library WHERE cover = ? AND visibility='public'
    UNION ALL
    SELECT 1 FROM article_references ar JOIN posts p ON p.id=ar.post_id WHERE ar.cover = ? AND p.status='published'
    LIMIT 1
  `).get(value, value));
}

export function listAttachments(): AttachmentWithUsage[] {
  const rows = db.prepare("SELECT * FROM attachments ORDER BY created_at DESC").all() as Attachment[];
  const sources = attachmentSources(db);
  const tracked = rows.map((row) => {
    const references = attachmentReferences(row.path, sources);
    return { ...row, references, referenced: references.length > 0, tracked: true };
  });

  const trackedPaths = new Set(rows.map((row) => row.path));
  const diskFiles = scanUploadDirectory();
  const untracked = diskFiles
    .filter((file) => !trackedPaths.has(file.path))
    .map((file) => {
      const references = attachmentReferences(file.path, sources);
      return {
        ...file,
        id: 0,
        post_id: null,
        references,
        referenced: references.length > 0,
        tracked: false,
      } satisfies AttachmentWithUsage;
    });

  return [...tracked, ...untracked].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const UPLOAD_MIME_BY_EXTENSION: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".zip": "application/zip",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

interface DiskAttachment extends Omit<Attachment, "id" | "post_id"> {
  post_id: null;
}

function scanUploadDirectory(): DiskAttachment[] {
  const root = getUploadDir();
  const files: DiskAttachment[] = [];

  function walk(root: string, directory: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.includes(".compressing-")) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(root, absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      const relative = path.relative(root, absolute).split(path.sep).join("/");
      if (!relative || relative.startsWith("..") || relative.includes("/../")) continue;
      const webPath = `/uploads/${relative}`;
      try {
        const stat = fs.statSync(absolute);
        files.push({
          post_id: null,
          path: webPath,
          original_name: path.basename(relative),
          mime_type: UPLOAD_MIME_BY_EXTENSION[path.extname(entry.name).toLowerCase()] || "application/octet-stream",
          size: stat.size,
          created_at: new Date(stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs).toISOString(),
        });
      } catch {
        // 文件可能在扫描过程中被清理，忽略本次扫描中的瞬时错误。
      }
    }
  }

  if (fs.existsSync(root)) walk(root, root);
  return files;
}

export function deleteAttachment(id: number): Attachment | undefined {
  const attachment = getAttachment(id);
  if (!attachment) return undefined;
  db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  return attachment;
}

export function updateAttachmentSize(id: number, size: number): void {
  db.prepare("UPDATE attachments SET size = ? WHERE id = ?").run(size, id);
}

/**
 * 后台仪表盘与 Telegram 概览用的附件计数。只统计数据库已入库的记录，
 * 不做磁盘扫描：listAttachments() 会递归扫描 uploads 目录并读取全部文章
 * 正文做引用匹配，计数场景没必要承担该成本；磁盘上未入库（untracked）
 * 的文件属于手动拷入的异常状态，也不应计入附件数。
 */
export function countAttachments(): number {
  return (db.prepare("SELECT COUNT(*) AS c FROM attachments").get() as { c: number }).c;
}
