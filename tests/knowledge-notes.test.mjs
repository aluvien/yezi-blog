import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-notes-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data/blog.db");
const { db } = await import("../src/lib/db/core.ts");
const { storeNote, readNote, readNoteHistory, setPublication, getPublishedNote, trashNote, renderNote } = await import(
  "../src/lib/knowledge/notes.ts"
);
const { recoverContent } = await import("../src/lib/db/content-trash.ts");
const { saveTopic, setItemTopics, browsePublicTopic } = await import("../src/lib/db/topics.ts");
const { queryPublicLife, queryKnowledge } = await import("../src/lib/knowledge/queries.ts");
test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});
const seed = { title: "", markdown: "笔记示例\n第二行", tags: ["知识"], doc: "" };
test("new notes are private, explicit publication freezes a snapshot, and stale writes conflict", () => {
  const n = storeNote(seed).note;
  assert.equal(n.title, "笔记示例");
  const topic = saveTopic("公开主题", "public", 0);
  setItemTopics("note", n.id, [topic]);
  const slug = db.prepare("SELECT slug FROM topics WHERE id=?").pluck().get(topic);
  assert.equal(queryPublicLife({ topic: slug }).total, 0);
  assert.equal(queryKnowledge({ view: "inbox" }).total, 1);
  const pub = setPublication(n.uuid, n.version, true).note;
  const draft = storeNote({ ...pub, title: "绝密标题", markdown: "隐藏的内容" }).note;
  assert.equal(getPublishedNote(n.uuid).title, n.title);
  assert.equal(queryPublicLife({ q: "隐藏" }).total, 0);
  assert.equal(browsePublicTopic(slug, "note", 1, 12).items[0].title, n.title);
  assert.equal(storeNote(pub).conflict, true);
  assert.equal(setPublication(pub.uuid, pub.version, true).conflict, true);
  assert.equal(readNoteHistory(n.uuid)[0].markdown, seed.markdown);
  assert.equal(trashNote(n.uuid, draft.version), true);
  assert.equal(getPublishedNote(n.uuid), null);
  assert(recoverContent(db.prepare("SELECT max(id) FROM content_trash").pluck().get()));
  assert.equal(readNote(n.uuid).published, false);
  assert.equal(readNote(n.uuid).title, draft.title);
  assert.equal(readNoteHistory(n.uuid)[0].markdown, seed.markdown);
});
test("published image set is transactionally replaced even when the draft changes", () => {
  const uuid = randomUUID();
  const url = "/api/knowledge/media/" + uuid;
  const n = storeNote({ ...seed, markdown: "![photo](" + url + ")" }).note;
  assert.equal(setPublication(n.uuid, n.version, true).ok, false);
  db.prepare("INSERT INTO knowledge_media VALUES(?,?,?,?)").run(uuid, "image/png", 1, new Date().toISOString());
  const pub = setPublication(n.uuid, n.version, true).note;
  const count = () => db.prepare("SELECT count(*) FROM note_public_media").pluck().get();
  assert.equal(count(), 1);
  const draft = storeNote({ ...pub, markdown: "图片已移除" }).note;
  assert.equal(count(), 1);
  const updated = setPublication(n.uuid, draft.version, true).note;
  assert.equal(count(), 0);
  assert.equal(setPublication(n.uuid, updated.version, false).ok, true);
  assert.equal(getPublishedNote(n.uuid), null);
});
test("public rendering strips unsafe tags and private destinations", () => {
  const html = renderNote(
    '[文字](/life?view=mine&item=abc) [关联资料](/admin/knowledge?item=xyz) <script>alert(1)</script><img src="/admin" onerror="alert(2)">',
  );
  assert.doesNotMatch(html, /mine|alert|onerror|admin/);
});
