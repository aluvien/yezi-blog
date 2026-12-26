import { createHash } from "node:crypto";
import path from "node:path";
import { parseHTML } from "linkedom";
import { normalizeReferenceUrl } from "@/lib/article-reference-normalize-url";
import { normalizeArticleReferenceSnapshot } from "@/lib/article-reference";

export const MB = 1024 * 1024;
export const MAX_UPLOAD = 512 * MB;
export const MAX_MANIFEST = 32 * MB;
export const MAX_FILES = 10_000;
export const MAX_ITEMS = 50_000;
export const MAX_MARKDOWN = 1_800_000;
export const MAX_CHUNK = 8 * MB;
export const FORMAT = "yezi-knowledge";
export const VERSION = 1;
export type RecordData = Record<string, string | number | null>;
export type ImportedText = { title: string; markdown: string; path: string; uuid: string };
export type ImportedBookmark = { title: string; url: string; category: string; note: string; uuid: string };

export function sha256(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

/** Identical files can be re-imported without creating new notes in another browser. */
export function stableId(input: string) {
  const hash = sha256(input);
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16), "8" + hash.slice(17, 20), hash.slice(20, 32)].join(
    "-",
  );
}

export function validPath(value: string) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 500 &&
    !/[\\\x00-\x1f\x7f]/.test(value) &&
    !/^[a-z]:/i.test(value) &&
    value.split("/").every((part) => part && part !== "." && part !== "..")
  );
}

export function parseMarkdownFile(name: string, data: Uint8Array): ImportedText {
  if (!validPath(name) || !/\.(?:md|markdown)$/i.test(name) || data.byteLength > MAX_MARKDOWN) {
    throw new Error("Markdown 文件名无效或超过 1.8 MB。");
  }
  const markdown = new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/\r\n?/g, "\n");
  if (!markdown.trim() || markdown.includes("\0")) throw new Error("笔记为空或不是 UTF-8 文本。");
  const first =
    markdown
      .split("\n")
      .find((line) => line.trim())
      ?.trim() ?? "";
  const title = (
    first.match(/^#{1,6}\s+(.+?)\s*#*$/)?.[1] || path.posix.basename(name).replace(/\.(?:md|markdown)$/i, "")
  ).slice(0, 180);
  return { title, markdown, path: name, uuid: stableId("md\0" + name + "\0" + markdown) };
}

/** Netscape bookmarks are loosely formatted HTML. Work with their tree without executing scripts. */
export function parseBookmarks(source: string) {
  if (Buffer.byteLength(source) > 8 * MB) throw new Error("书签文件超过 8 MB。");
  const { document } = parseHTML(source);
  if (!document.querySelector("dl")) throw new Error("请使用浏览器导出的 HTML 书签文件。");
  const bookmarks: ImportedBookmark[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  let invalid = 0;
  for (const link of document.querySelectorAll("a")) {
    if (bookmarks.length + invalid + duplicates >= MAX_ITEMS) throw new Error("书签数量超过上限。");
    let url: string;
    try {
      const href = Array.from(link.attributes).find((attr) => attr.name.toLowerCase() === "href")?.value;
      url = normalizeArticleReferenceSnapshot({ url: normalizeReferenceUrl(href) }).canonicalUrl;
    } catch {
      invalid++;
      continue;
    }
    if (seen.has(url)) {
      duplicates++;
      continue;
    }
    seen.add(url);
    const folders: string[] = [];
    for (let node = link.parentElement; node; node = node.parentElement) {
      if (node.localName !== "dl") continue;
      const previous = node.previousElementSibling;
      const heading = previous?.localName === "dt" ? previous.querySelector("h3") : previous;
      if (heading?.localName === "h3" && heading.textContent?.trim()) folders.unshift(heading.textContent.trim());
    }
    const description = link.parentElement?.nextElementSibling;
    bookmarks.push({
      title: link.textContent?.trim().slice(0, 300) || url,
      url,
      category: folders.join(" / ").slice(0, 80),
      note: description?.localName === "dd" ? (description.textContent ?? "").trim().slice(0, 2000) : "",
      uuid: stableId("bookmark\0" + url),
    });
  }
  return { bookmarks, duplicates, invalid };
}

export function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

export function privateImageId(digest: string) {
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    "4" + digest.slice(13, 16),
    "8" + digest.slice(17, 20),
    digest.slice(20, 32),
  ].join("-");
}

export function parseRecord(value: unknown, fields: readonly string[]): RecordData {
  const result: RecordData = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("知识包记录格式无效。");
  for (const key of Object.keys(value)) {
    const cell = (value as Record<string, unknown>)[key];
    if (!fields.includes(key) || !(cell === null || typeof cell === "string" || Number.isFinite(cell))) {
      throw new Error("知识包包含未知字段或无效数据。");
    }
    result[key] = cell as RecordData[string];
  }
  return result;
}
