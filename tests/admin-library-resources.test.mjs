import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-resource-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "db.sqlite");
const { db, createAttachment, listImageAttachmentsPage, listTrackedAttachmentsPage } = await import("../src/lib/db.ts");
const { exportLibrary } = await import("../src/lib/admin/library-export.ts");
test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});
test("image pagination searches literal wildcards and excludes other types", () => {
  for (let i = 0; i < 42; i++)
    createAttachment({ path: `/uploads/${i}.png`, original_name: `image${i}.png`, mime_type: "image/png", size: 1 });
  createAttachment({ path: "/uploads/100%.png", original_name: "100%.png", mime_type: "image/png", size: 1 });
  createAttachment({ path: "/uploads/note.txt", original_name: "note.txt", mime_type: "text/plain", size: 1 });
  assert.equal(listImageAttachmentsPage(1, "").items.length, 40);
  assert.equal(listImageAttachmentsPage(1, "").hasMore, true);
  assert.equal(listImageAttachmentsPage(2, "").items.length, 3);
  assert.deepEqual(
    listImageAttachmentsPage(1, "%").items.map((row) => row.original_name),
    ["100%.png"],
  );
  assert.equal(listTrackedAttachmentsPage(1, "note").items.length, 1);
});
test("exports preserve private data and escape bookmark content", () => {
  const items = [
    { url: 'https://example.com/?q="x"&a=1', title: "<script>", category: "", note: "私人 & 注释" },
    { url: "javascript:alert(1)", title: "bad", category: "", note: "" },
  ];
  const result = exportLibrary(items, "html");
  assert.match(result.body, /&lt;script&gt;/);
  assert.match(result.body, /&quot;x&quot;&amp;a=1/);
  assert.doesNotMatch(result.body, /javascript:/);
  assert.equal(JSON.parse(exportLibrary(items, "json").body)[0].note, "私人 & 注释");
  assert.match(exportLibrary(items, "markdown").body, /私人 & 注释/);
});
test("ordinary attachment pages do not read reference sources and do not claim files are unused", () => {
  // Record prepared SQL so this test detects accidental source-table scans.
  const original = db.prepare;
  const statements = [];
  db.prepare = function (sql, ...args) {
    statements.push(sql);
    return original.call(this, sql, ...args);
  };
  try {
    const page = listTrackedAttachmentsPage(1, "");
    assert.ok(page.items.length);
    assert.ok(page.items.every((item) => item.referenced === null && item.references.length === 0));
    assert.equal(statements.length, 1);
    assert.match(statements[0], /FROM attachments/);
  } finally {
    db.prepare = original;
  }
});
test("explicit attachment scan still protects references in trash and editor history", async () => {
  const { listAttachments } = await import("../src/lib/db.ts");
  const trashPath = "/uploads/trash-protected.png";
  const historyPath = "/uploads/history-protected.png";
  for (const file of [trashPath, historyPath])
    createAttachment({ path: file, original_name: file.split("/").pop(), mime_type: "image/png", size: 1 });
  db.prepare("INSERT INTO content_trash (type, title, payload, deleted_at) VALUES (?, ?, ?, ?)").run(
    "post",
    "trash",
    JSON.stringify({ content: trashPath }),
    "2026-01-01",
  );
  db.prepare("INSERT INTO editor_revisions (draft_key, payload, saved_at) VALUES (?, ?, ?)").run(
    "draft",
    JSON.stringify({ content: historyPath }),
    "2026-01-01",
  );
  const attachments = listAttachments();
  assert.equal(attachments.find((item) => item.path === trashPath)?.referenced, true);
  assert.equal(attachments.find((item) => item.path === historyPath)?.referenced, true);
});
test("streaming export uses bounded cursor batches and produces valid formats", async () => {
  const { libraryExportChunks } = await import("../src/lib/admin/library-export.ts");
  const rows = Array.from({ length: 205 }, (_, i) => ({
    id: i + 1,
    url: `https://example.com/${i}`,
    title: `Title ${i}`,
    note: "private <note>",
    category: "",
  }));
  const calls = [];
  const fetch = (after, upper) => {
    calls.push([after, upper]);
    return rows.filter((item) => item.id > after && item.id <= upper).slice(0, 50);
  };
  const json = [...libraryExportChunks("json", 203, fetch)].join("");
  assert.equal(JSON.parse(json).length, 203);
  assert.deepEqual(
    calls.map(([after]) => after),
    [0, 50, 100, 150, 200, 203],
  );
  assert.equal(JSON.parse([...libraryExportChunks("json", 0, fetch)].join("")).length, 0);
  assert.match([...libraryExportChunks("html", 1, fetch)].join(""), /private &lt;note&gt;/);
  assert.match([...libraryExportChunks("markdown", 1, fetch)].join(""), /private <note>/);
});
test("deleting a referenced attachment is rejected by the existing safety check", async () => {
  const { listAttachments } = await import("../src/lib/db.ts");
  const { trashAttachment } = await import("../src/lib/attachment-trash.ts");
  const item = listAttachments().find((row) => row.path === "/uploads/history-protected.png");
  assert.ok(item);
  await assert.rejects(trashAttachment(item), /正在网站中使用/);
  assert.ok(db.prepare("SELECT 1 FROM attachments WHERE id = ?").get(item.id));
});
