import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import Database from "better-sqlite3";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-knowledge-media-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db } = await import("../src/lib/db/core.ts");
const { saveKnowledgeImage, readKnowledgeImage, isPublishedKnowledgeImage, knowledgeMediaPath, validateKnowledgeImage } = await import("../src/lib/knowledge/media.ts");
const { verifyKnowledgeMedia } = await import("../src/lib/knowledge/media-backup.ts");
test.after(() => { db.close(); fs.rmSync(root, { recursive: true, force: true }); });

test("stored images are private until a published note references them and become private on withdrawal", async () => {
  const data = await sharp({ create: { width: 3, height: 4, channels: 3, background: "red" } }).png().toBuffer();
  const image = await saveKnowledgeImage(data, "image/png");
  assert.match(image.url, /^\/api\/knowledge\/media\//);
  assert.equal((await readKnowledgeImage(image.id)).mime, "image/png");
  assert.equal(isPublishedKnowledgeImage(image.id), false);
  db.prepare("INSERT INTO notes(id,published_at,created_at,updated_at) VALUES(?,?,?,?)").run(9991, null, "2026-01-01", "2026-01-01");
  db.prepare("INSERT INTO note_public_media(note_id,media_uuid) VALUES(?,?)").run(9991, image.id);
  assert.equal(isPublishedKnowledgeImage(image.id), false);
  db.prepare("UPDATE notes SET published_at=? WHERE id=?").run("2026-01-01", 9991);
  assert.equal(isPublishedKnowledgeImage(image.id), true);
  db.prepare("UPDATE notes SET published_at=NULL WHERE id=?").run(9991);
  assert.equal(isPublishedKnowledgeImage(image.id), false);
  assert.equal(knowledgeMediaPath("../etc/passwd"), null);
  await assert.rejects(validateKnowledgeImage(data, "image/jpeg"));
  await assert.rejects(validateKnowledgeImage(Buffer.from('<svg onload="alert(1)"/>'), "image/svg+xml"));
  assert.equal(fs.statSync(knowledgeMediaPath(image.id)).mode & 0o777, 0o600);
  verifyKnowledgeMedia(db, path.join(root, "data"));
  fs.truncateSync(knowledgeMediaPath(image.id), 1);
  assert.throws(() => verifyKnowledgeMedia(db, path.join(root, "data")), /笔记图片/);
});

test("old backups without the media table remain valid", () => {
  const legacy = new Database(":memory:");
  try { assert.doesNotThrow(() => verifyKnowledgeMedia(legacy, root)); } finally { legacy.close(); }
});
