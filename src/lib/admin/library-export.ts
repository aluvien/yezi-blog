export type ExportReference = { url: string; title: string; category: string; note: string; [key: string]: unknown };
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function exportLibrary(
  items: ExportReference[],
  format: string,
): { body: string; type: string; extension: string } | null {
  if (format === "json")
    return { body: JSON.stringify(items, null, 2), type: "application/json; charset=utf-8", extension: "json" };
  if (format === "markdown")
    return {
      body: items.map((item) => `## ${item.title.replace(/[\r\n]/g, " ")}\n\n${item.url}\n\n${item.note}\n`).join("\n"),
      type: "text/markdown; charset=utf-8",
      extension: "md",
    };
  if (format === "html") {
    const entries = items
      .filter((item) => {
        try {
          return ["http:", "https:"].includes(new URL(item.url).protocol);
        } catch {
          return false;
        }
      })
      .map(
        (item) =>
          `    <DT><A HREF="${html(item.url)}">${html(item.title || item.url)}</A>${item.note ? `\n    <DD>${html(item.note)}` : ""}`,
      )
      .join("\n");
    return {
      body: `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>收藏</TITLE>\n<H1>收藏</H1>\n<DL><p>\n${entries}\n</DL><p>\n`,
      type: "text/html; charset=utf-8",
      extension: "html",
    };
  }
  return null;
}

export type ExportFormat = "json" | "markdown" | "html";
export function exportFormat(value: string): { format: ExportFormat; type: string; extension: string } | null {
  if (value === "json") return { format: value, type: "application/json; charset=utf-8", extension: "json" };
  if (value === "markdown") return { format: value, type: "text/markdown; charset=utf-8", extension: "md" };
  if (value === "html") return { format: value, type: "text/html; charset=utf-8", extension: "html" };
  return null;
}

/** Keyset batches do not hold a SQLite cursor or transaction while the client downloads. */
export function* libraryExportChunks<T extends ExportReference & { id: number }>(
  format: ExportFormat,
  maxId: number,
  fetchBatch: (afterId: number, maxId: number) => T[],
): Generator<string> {
  let cursor = 0;
  let first = true;
  if (format === "json") yield "[\n";
  if (format === "html")
    yield '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>收藏</TITLE>\n<H1>收藏</H1>\n<DL><p>\n';
  for (;;) {
    const rows = fetchBatch(cursor, maxId);
    if (!rows.length) break;
    let chunk = "";
    for (const item of rows) {
      if (format === "json") {
        chunk += `${first ? "" : ",\n"}${JSON.stringify(item)}`;
        first = false;
      } else if (format === "markdown")
        chunk += `## ${item.title.replace(/[\r\n]/g, " ")}\n\n${item.url}\n\n${item.note}\n\n`;
      else {
        let valid = false;
        try {
          valid = ["http:", "https:"].includes(new URL(item.url).protocol);
        } catch {
          /* Invalid bookmark URL. */
        }
        if (valid)
          chunk += `    <DT><A HREF="${html(item.url)}">${html(item.title || item.url)}</A>${item.note ? `\n    <DD>${html(item.note)}` : ""}\n`;
      }
    }
    cursor = rows[rows.length - 1].id;
    if (chunk) yield chunk;
  }
  if (format === "json") yield "\n]";
  if (format === "html") yield "</DL><p>\n";
}
