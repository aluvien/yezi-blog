import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import Database from "better-sqlite3";
import sharp from "sharp";
import { gzipSync } from "node:zlib";
import * as tar from "tar";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-transfer-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db } = await import("../src/lib/db/core.ts");
const { runMigrations } = await import("../src/lib/db/migrations.ts");
const { collectPackage } = await import("../src/lib/knowledge/transfer-export.ts");
const { loadInput } = await import("../src/lib/knowledge/transfer-input.ts");
const { analyzeBundle, importBundle, checkMedia } = await import("../src/lib/knowledge/transfer-import.ts");
const { writePackage, openPackage } = await import("../src/lib/knowledge/transfer-package.ts");
const { parseBookmarks, parseMarkdownFile, sha256 } = await import("../src/lib/knowledge/transfer-format.ts");
const { startStage, withStage, appendPart, filesFor } = await import("../src/lib/knowledge/transfer-staging.ts");

test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});
function dir() {
  return fs.mkdtempSync(path.join(root, "work-"));
}
function target() {
  const result = new Database(":memory:");
  result.pragma("foreign_keys=ON");
  runMigrations(result);
  return result;
}

test("bookmark import preserves metadata, skips unsafe and duplicate addresses", () => {
  const html =
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>开发</H3><DL><p><DT><A HREF="https://example.org/#top">标题 &amp; 内容</A><DD>本人备注<DT><A HREF="https://example.org/">重复</A><DT><A HREF="javascript:alert(1)">脚本</A></DL></DL>';
  const parsed = parseBookmarks(html);
  assert.equal(parsed.bookmarks[0].category, "开发");
  assert.equal(parsed.bookmarks[0].title, "标题 & 内容");
  assert.equal(parsed.bookmarks[0].note, "本人备注");
  assert.equal(parsed.duplicates, 1);
  assert.equal(parsed.invalid, 1);
  assert.throws(() => parseMarkdownFile("../secret.md", Buffer.from("secret")));
  assert.throws(() => parseMarkdownFile("bad.md", Buffer.from([255])));
});

test("Markdown folders import images to private storage and skip repeat imports", async (t) => {
  const dest = target();
  t.after(() => dest.close());
  const folder = dir();
  const file = path.join(folder, "text");
  const image = path.join(folder, "media");
  fs.writeFileSync(file, "# 旅行\n\n![街道](../img/p.png)");
  await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } })
    .png()
    .toFile(image);
  const input = await loadInput(
    [
      { name: "日志/旅行.md", file },
      { name: "img/p.png", file: image },
    ],
    path.join(folder, "stage"),
  );
  assert.match(input.bundle.items[0].data.markdown, /\/api\/knowledge\/media\//);
  const staged = path.join(folder, "stage");
  await checkMedia(input.bundle, staged);
  assert.equal(analyzeBundle(dest, input.bundle).preview.added, 1);
  assert.equal(dest.prepare("SELECT count(*) FROM notes").pluck().get(), 0);
  importBundle(dest, input.bundle, staged);
  const note = dest.prepare("SELECT * FROM notes").get();
  assert.equal(note.published_at, null);
  assert.equal(dest.prepare("SELECT count(*) FROM knowledge_media").pluck().get(), 1);
  assert.equal(importBundle(dest, input.bundle, staged).duplicates, 1);
});

test("transfer preserves private reading state, topics and links in JSON and compressed packages", async (t) => {
  const source = target();
  t.after(() => source.close());
  const stamp = "2026-12-26T04:00:00Z";
  const url = "https://example.org/read";
  const key = sha256(url);
  const archived = "data/reference-archives/" + key + ".html.gz";
  fs.mkdirSync(path.join(root, "data/reference-archives"), { recursive: true });
  fs.writeFileSync(path.join(root, archived), gzipSync("<p>原网页</p>"));
  source
    .prepare(
      "INSERT INTO notes(title,markdown,doc,tags,created_at,updated_at,published_title,published_markdown,published_at) VALUES(?,?,?,?,?,?,?,?,?)",
    )
    .run("想法", "私人稿", "", "[]", stamp, stamp, "公开", "公开稿", stamp);
  source
    .prepare(
      "INSERT INTO note_revisions(note_id,version,title,markdown,doc,tags,saved_at) VALUES(1,1,'旧稿','历史文档','','[]',?)",
    )
    .run(stamp);
  source
    .prepare(
      "INSERT INTO reference_library(url,canonical_url,title,note,created_at,updated_at,visibility) VALUES(?,?,?,?,?,?,'public')",
    )
    .run(url, url, "书摘", "私人备注", stamp, stamp);
  source
    .prepare(
      "INSERT INTO article_reference_archives(canonical_url,url,reader_text,reader_markdown,raw_path,content_hash,captured_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    )
    .run(url, url, "原文", "原文", archived, "hash", stamp, stamp);
  source.prepare("INSERT INTO reference_reading VALUES(1,'hash',0.6,?)").run(stamp);
  source
    .prepare(
      "INSERT INTO reference_annotations(reference_id,content_hash,start_offset,quote,note,created_at) VALUES(1,'hash',0,'原文','摘录',?)",
    )
    .run(stamp);
  source.prepare("INSERT INTO topics(name,slug,visibility) VALUES('阅读','books','public')").run();
  source.prepare("INSERT INTO topic_items VALUES(1,'reference',1)").run();
  source
    .prepare(
      "INSERT INTO knowledge_links SELECT a.uuid,b.uuid FROM knowledge_items a,knowledge_items b WHERE a.type='note' AND b.type='reference'",
    )
    .run();
  source
    .prepare("INSERT INTO posts(title,slug,content,created_at,updated_at) VALUES('文章','post','文章内容',?,?)")
    .run(stamp, stamp);
  const fileName = "document.txt";
  const upload = path.join(root, "data", "uploads", fileName);
  fs.mkdirSync(path.dirname(upload), { recursive: true });
  fs.writeFileSync(upload, "一段随笔");
  source
    .prepare("INSERT INTO attachments(post_id,path,original_name,mime_type,size,created_at) VALUES(1,?,?,?,?,?)")
    .run("/uploads/" + fileName, fileName, "text/plain", fs.statSync(upload).size, stamp);
  for (const compressed of [true, false]) {
    const dest = target();
    t.after(() => dest.close());
    const folder = dir();
    const bundle = collectPackage(source, folder);
    const file = await writePackage(folder, bundle, compressed);
    const stage = path.join(folder, "destination");
    const restored = await openPackage(file, stage, compressed);
    const { preview } = analyzeBundle(dest, restored);
    assert.equal(preview.added, 2);
    assert.equal(preview.snapshots, 1);
    assert.equal(preview.publicCount, 2);
    await checkMedia(restored, stage);
    importBundle(dest, restored, stage);
    assert.equal(dest.prepare("SELECT count(*) FROM notes WHERE published_at IS NOT NULL").pluck().get(), 0);
    assert.equal(dest.prepare("SELECT count(*) FROM notes WHERE markdown LIKE '%文章内容%'").pluck().get(), 1);
    const privateFile = sha256("一段随笔");
    assert.equal(fs.readFileSync(path.join(root, "data/knowledge-files", privateFile), "utf8"), "一段随笔");
    assert.equal(
      dest
        .prepare("SELECT count(*) FROM notes WHERE markdown LIKE ?")
        .pluck()
        .get("%asset=" + privateFile + "%"),
      1,
    );
    assert.equal(dest.prepare("SELECT count(*) FROM attachments").pluck().get(), 0);
    assert.equal(dest.prepare("SELECT visibility FROM reference_library").pluck().get(), "private");
    assert.equal(dest.prepare("SELECT visibility FROM topics").pluck().get(), "private");
    assert.equal(dest.prepare("SELECT count(*) FROM topic_items").pluck().get(), 1);
    assert.equal(dest.prepare("SELECT count(*) FROM knowledge_links").pluck().get(), 1);
    assert.equal(dest.prepare("SELECT note FROM reference_annotations").pluck().get(), "摘录");
    assert.equal(dest.prepare("SELECT progress FROM reference_reading").pluck().get(), 0.6);
    assert.equal(dest.prepare("SELECT markdown FROM note_revisions").pluck().get(), "历史文档");
    assert.equal(dest.prepare("SELECT reader_text FROM article_reference_archives").pluck().get(), "原文");
    assert.equal(dest.prepare("SELECT count(*) FROM sessions").pluck().get(), 0);
    dest.prepare("UPDATE notes SET title='已修改' WHERE title='想法'").run();
    importBundle(dest, restored, stage, true);
    assert.equal(dest.prepare("SELECT count(*) FROM notes WHERE title='已修改'").pluck().get(), 1);
    assert.equal(dest.prepare("SELECT count(*) FROM notes").pluck().get(), 2);
    assert.deepEqual(dest.pragma("foreign_key_check"), []);
  }
});

test("unsafe tar entries and mismatched file hashes are rejected", async () => {
  const folder = dir();
  fs.writeFileSync(path.join(folder, "manifest.json"), "{}");
  fs.symlinkSync("manifest.json", path.join(folder, "link"));
  const file = path.join(folder, "bad.tar.gz");
  await tar.c({ cwd: folder, file, gzip: true }, ["manifest.json", "link"]);
  await assert.rejects(openPackage(file, path.join(folder, "stage"), true));
  const forged = path.join(folder, "forged.json");
  fs.writeFileSync(
    forged,
    JSON.stringify({
      format: "yezi-knowledge",
      version: 1,
      items: [],
      members: [],
      links: [],
      topics: [],
      files: [{ name: "fake.png", size: 1, sha256: "0".repeat(64), data: "AA==" }],
    }),
  );
  await assert.rejects(openPackage(forged, path.join(folder, "second"), false), /附件校验失败/);
});

test("upload parts are scoped to the session, bounded and safe to retry", async () => {
  const id = startStage("test-owner", [{ name: "folder/文档.md", size: 6 }], "test");
  await assert.rejects(
    withStage("other-account", id, async () => {}),
    /过期/,
  );
  await withStage("test-owner", id, async (dir, data) => {
    const request = (bytes) => new Request("https://example.org", { method: "POST", body: bytes });
    assert.equal(await appendPart(dir, data, 0, 0, request("abc")), 3);
    await assert.rejects(appendPart(dir, data, 0, 0, request("abc")), /位置/);
    await assert.rejects(appendPart(dir, data, 0, 3, request("long")), /限制/);
    assert.throws(() => filesFor(dir, data), /未完成/);
    assert.equal(await appendPart(dir, data, 0, 3, request("def")), 6);
    assert.equal(fs.readFileSync(filesFor(dir, data)[0].file, "utf8"), "abcdef");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test("a failed import rolls back private media and database rows", async (t) => {
  const dest = target();
  t.after(() => dest.close());
  const folder = dir();
  const file = path.join(folder, "text");
  const image = path.join(folder, "media");
  fs.writeFileSync(file, "![图](photo.png)");
  await sharp({ create: { width: 3, height: 4, channels: 3, background: "blue" } })
    .png()
    .toFile(image);
  const stage = path.join(folder, "stage");
  const input = await loadInput(
    [
      { name: "文档.md", file },
      { name: "photo.png", file: image },
    ],
    stage,
  );
  const media = input.bundle.items[0].media[0];
  await checkMedia(input.bundle, stage);
  dest.exec("CREATE TRIGGER stop_import BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'blocked'); END");
  assert.throws(() => importBundle(dest, input.bundle, stage), /blocked/);
  assert.equal(fs.existsSync(path.join(root, "data", media)), false);
  assert.equal(dest.prepare("SELECT count(*) FROM knowledge_media").pluck().get(), 0);
  assert.equal(dest.prepare("SELECT count(*) FROM knowledge_items").pluck().get(), 0);
});

test("publish is explicit and only restores supported public media", async (t) => {
  const dest = target();
  t.after(() => dest.close());
  const folder = dir();
  const file = path.join(folder, "text");
  const image = path.join(folder, "media");
  fs.writeFileSync(file, "![公开照片](p.png)");
  await sharp({ create: { width: 3, height: 3, channels: 3, background: "green" } })
    .png()
    .toFile(image);
  const stage = path.join(folder, "stage");
  const input = await loadInput(
    [
      { name: "文档.md", file },
      { name: "p.png", file: image },
    ],
    stage,
  );
  const note = input.bundle.items[0];
  note.data.published_title = "公开";
  note.data.published_markdown = note.data.markdown;
  note.data.published_at = "2026-01-01";
  note.data.markdown = "私人编辑内容";
  await checkMedia(input.bundle, stage);
  importBundle(dest, input.bundle, stage, true);
  assert.equal(dest.prepare("SELECT published_title FROM notes").pluck().get(), "公开");
  assert.equal(dest.prepare("SELECT markdown FROM notes").pluck().get(), "私人编辑内容");
  assert.equal(dest.prepare("SELECT count(*) FROM note_public_media").pluck().get(), 1);
});

test("archive diagrams allow the renderer's closing tags and local arrow marker only", async () => {
  const folder = dir();
  fs.mkdirSync(path.join(folder, "files"));
  const url = "https://example.org/diagram";
  const name = "ref/" + sha256(url) + "/" + sha256("mermaid:sample") + ".svg";
  function verify(markup) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg">' + markup + "</svg>";
    const digest = sha256(svg);
    fs.writeFileSync(path.join(folder, "files", digest), svg);
    return checkMedia(
      { files: [{ name, sha256: digest }], items: [{ type: "reference", archive: { canonical_url: url }, media: [name] }] },
      folder,
    );
  }
  await verify(
    '<defs><marker id="arrow"><path d="M0,0 L8,4"/></marker></defs><style>.node{fill:#fff}</style><path marker-end="url(#arrow)"/><text>阅读与摘录</text>',
  );
  for (const code of [
    "<script/>",
    '<rect onclick="x()"/>',
    '<image href="https://example.org/pic"/>',
    '<style>@import "https://example.org/s";</style>',
    '<rect fill="url(https://example.org)"/>',
  ]) {
    await assert.rejects(verify(code), /不安全/);
  }
});

test("reject an export that cannot fit the importer's expanded media limit", async () => {
  const files = Array.from({ length: 27 }, (_, i) => ({ sha256: sha256(String(i)), size: 20 * 1024 * 1024 }));
  await assert.rejects(writePackage(dir(), { files, items: [], topics: [], links: [], members: [] }, true), /超过知识包导入上限/);
});
