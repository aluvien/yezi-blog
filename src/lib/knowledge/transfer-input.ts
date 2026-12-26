import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { detectSafeRasterImageMime } from "@/lib/image-signature";
import {
  parseBookmarks,
  parseMarkdownFile,
  sha256,
  MAX_MARKDOWN,
  MAX_MANIFEST,
  MB,
  validPath,
  privateImageId,
} from "./transfer-format";
import { openPackage, emptyBundle, stageFile, type TransferEntry } from "./transfer-package";
import { bookmarkEntry } from "./transfer-import";

export type Upload = { name: string; file: string };
export type Input = { bundle: ReturnType<typeof emptyBundle>; invalid: number; duplicates: number; warnings: string[] };

function localImages(
  markdown: string,
  name: string,
  files: Map<string, string>,
  directory: string,
  input: Input,
  entry: TransferEntry,
) {
  const changes = new Map<string, string>();
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (token.type !== "image") return;
    let href: string;
    try {
      href = decodeURIComponent(token.href);
    } catch {
      return;
    }
    if (/^(?:[a-z]+:|\/|\\)/i.test(href)) return;
    const relative = path.posix.normalize(path.posix.join(path.posix.dirname(name), href));
    const source = files.get(relative);
    if (!source) {
      if (input.warnings.length < 12) input.warnings.push(name + " 未找到相对图片 " + href.slice(0, 120));
      return;
    }
    if (fs.statSync(source).size > 20 * MB) throw new Error("相对图片超过 20 MB。");
    const raw = fs.readFileSync(source);
    const mime = detectSafeRasterImageMime(raw);
    if (!mime) throw new Error("只支持安全的栅格图片。");
    const id = privateImageId(sha256(raw));
    const dest = "knowledge-media/" + id;
    stageFile(directory, input.bundle, dest, source, mime);
    entry.media = [...new Set([...(entry.media ?? []), dest])];
    changes.set(token.raw, token.raw.replace(token.href, "/api/knowledge/media/" + id));
  });
  for (const [before, after] of changes) markdown = markdown.split(before).join(after);
  return markdown;
}

export async function loadInput(uploads: Upload[], directory: string): Promise<Input> {
  if (!uploads.length || uploads.some((file) => !validPath(file.name))) throw new Error("请选择有效文件。");
  const first = uploads[0];
  const input: Input = { bundle: emptyBundle(), invalid: 0, duplicates: 0, warnings: [] };
  if (uploads.length === 1 && /\.(?:json|tar\.gz|tgz)$/i.test(first.name)) {
    input.bundle = await openPackage(first.file, directory, !first.name.toLowerCase().endsWith(".json"));
    return input;
  }
  fs.mkdirSync(directory, { mode: 0o700 });
  if (uploads.length === 1 && /\.html?$/i.test(first.name)) {
    if (fs.statSync(first.file).size > 8 * MB) throw new Error("书签文件超过 8 MB。");
    const result = parseBookmarks(fs.readFileSync(first.file, "utf8"));
    input.bundle.items = result.bookmarks.map(bookmarkEntry);
    input.duplicates = result.duplicates;
    input.invalid = result.invalid;
    return input;
  }
  const files = new Map(uploads.map((u) => [u.name, u.file]));
  if (files.size !== uploads.length) throw new Error("文件路径重复，请分别导入同名文件。");
  const now = new Date().toISOString();
  const ids = new Set<string>();
  let bytes = 0;
  for (const { name, file } of uploads) {
    if (!/\.(?:md|markdown)$/i.test(name)) {
      if (!/\.(?:png|avif|jpe?g|gif|webp)$/i.test(name)) input.invalid++;
      continue;
    }
    const size = fs.statSync(file).size;
    bytes += size;
    if (bytes > MAX_MANIFEST) throw new Error("请将超过 32 MB 的 Markdown 文本分批导入。");
    try {
      if (size > MAX_MARKDOWN) throw new Error("超过 1.8 MB");
      const note = parseMarkdownFile(name, fs.readFileSync(file));
      if (ids.has(note.uuid)) {
        input.duplicates++;
        continue;
      }
      const item: TransferEntry = {
        type: "note",
        uuid: note.uuid,
        state: { inbox: 1 },
        data: {
          title: note.title,
          markdown: note.markdown,
          doc: "",
          tags: "[]",
          version: 1,
          created_at: now,
          updated_at: now,
        },
      };
      item.data.markdown = localImages(note.markdown, name, files, directory, input, item);
      ids.add(note.uuid);
      input.bundle.items.push(item);
    } catch {
      input.invalid++;
      if (input.warnings.length < 12) input.warnings.push(name + " 无法解析，请核对 UTF-8 编码、图片和文件大小。");
    }
  }
  if (!input.bundle.items.length) throw new Error("未找到可导入的 Markdown 文件。");
  return input;
}
