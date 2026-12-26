import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { detectSafeRasterImageMime } from "@/lib/image-signature";
import { withDataFileMutation } from "@/lib/data-files-lock";
import { getProjectRoot } from "@/lib/uploads";
import { db } from "@/lib/db/core";
import { currentDataEpoch } from "@/lib/cloud-restore-guard";

export const MEDIA_FILE_LIMIT = 20 * 1024 * 1024;
export const MEDIA_REQUEST_LIMIT = MEDIA_FILE_LIMIT + 1024 * 1024;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const types = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);
export function isKnowledgeMediaId(id: string): boolean {
  return ID.test(id);
}
export function knowledgeMediaDirectory(): string {
  return path.join(getProjectRoot(), "data", "knowledge-media");
}
export function knowledgeMediaPath(id: string): string | null {
  return isKnowledgeMediaId(id) ? path.join(knowledgeMediaDirectory(), id) : null;
}
export function knowledgeMediaUrl(id: string): string {
  if (!isKnowledgeMediaId(id)) throw new Error("无效图片标识");
  return `/api/knowledge/media/${id}`;
}

/** Inert raster formats only, checked from bytes and independently by Sharp. */
export async function validateKnowledgeImage(data: Uint8Array, mime: string): Promise<string> {
  if (!data.length || data.length > MEDIA_FILE_LIMIT) throw new Error("图片大小无效");
  const detected = detectSafeRasterImageMime(data);
  if (!detected || !types.has(detected) || detected !== mime) throw new Error("图片内容与类型不匹配");
  const meta = await sharp(data, { limitInputPixels: 40_000_000 }).metadata();
  if (!meta.width || !meta.height || meta.width * meta.height > 40_000_000) throw new Error("图片分辨率过大");
  return detected;
}
export async function saveKnowledgeImage(
  data: Uint8Array,
  mime: string,
  epoch = currentDataEpoch(),
): Promise<{ id: string; url: string }> {
  await validateKnowledgeImage(data, mime);
  return withDataFileMutation(async () => {
    const directory = knowledgeMediaDirectory();
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const id = crypto.randomUUID();
    const file = path.join(directory, id);
    await fs.writeFile(file, data, { flag: "wx", mode: 0o600 });
    try {
      db.prepare("INSERT INTO knowledge_media(uuid,mime,size,created_at) VALUES(?,?,?,?)").run(
        id,
        mime,
        data.byteLength,
        new Date().toISOString(),
      );
    } catch (error) {
      await fs.unlink(file).catch(() => {});
      throw error;
    }
    return { id, url: knowledgeMediaUrl(id) };
  }, epoch);
}

/** A current published snapshot, rather than an editable draft, controls anonymous access. */
export function isPublishedKnowledgeImage(id: string): boolean {
  if (!isKnowledgeMediaId(id)) return false;
  return !!db
    .prepare(
      "SELECT 1 FROM note_public_media m JOIN notes n ON n.id=m.note_id WHERE m.media_uuid=? AND n.published_at IS NOT NULL LIMIT 1",
    )
    .get(id);
}
export async function readKnowledgeImage(id: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string } | null> {
  const file = knowledgeMediaPath(id);
  if (!file) return null;
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MEDIA_FILE_LIMIT) return null;
    const bytes = await fs.readFile(file);
    const mime = detectSafeRasterImageMime(bytes);
    if (!mime || !types.has(mime)) return null;
    return { bytes: new Uint8Array(bytes), mime };
  } catch {
    return null;
  }
}
