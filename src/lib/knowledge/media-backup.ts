import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

/** Check database/file consistency in the detached backup or a stopped data root. */
export function verifyKnowledgeMedia(database: Database.Database, dataRoot: string): void {
  if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='knowledge_media'").get()) return;
  const records = database.prepare("SELECT uuid, size FROM knowledge_media").all() as { uuid: string; size: number }[];
  const directory = path.join(dataRoot, "knowledge-media");
  for (const { uuid, size } of records) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > 20 * 1024 * 1024
    )
      throw new Error("备份中的笔记图片记录无效");
    try {
      const file = path.join(directory, uuid);
      const root = fs.realpathSync(directory);
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size !== size || !fs.realpathSync(file).startsWith(root + path.sep))
        throw new Error("文件不一致");
    } catch {
      throw new Error(`备份缺少笔记图片：${uuid}`);
    }
  }
}
