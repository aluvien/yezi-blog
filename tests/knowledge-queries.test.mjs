import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-knowledge-query-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db, createPost, createMoment, createWork, createLifeEvent, registerGithubRepository } = await import(
  "../src/lib/db.ts"
);
const { saveTopic, setItemTopics } = await import("../src/lib/db/topics.ts");
const { queryKnowledge, queryKnowledgeItem, queryPublicLife } = await import("../src/lib/knowledge/queries.ts");
test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const topic = saveTopic("数据库与编程", "public", 0);
const privateTopic = saveTopic("私人研究", "private", 0);
const slug = db.prepare("SELECT slug FROM topics WHERE id=?").pluck().get(topic);
const hiddenSlug = db.prepare("SELECT slug FROM topics WHERE id=?").pluck().get(privateTopic);
const post = createPost({ title: "查询", slug: "query", content: "中文数据库检索", status: "published" });
const draft = createPost({ title: "未发布文章", slug: "hidden", content: "查询", status: "draft" });
const moment = createMoment({ content: "日常记录" });
const work = createWork({ title: "分类", description: "作品说明" });
const event = createLifeEvent({ title: "旅行", occurred_at: "2024-01-01", content: "行程", date_precision: "day" });
const repo = registerGithubRepository({
  owner: "yezi",
  name: "demo",
  fullName: "yezi/demo",
  repoUrl: "https://github.com/yezi/demo",
});
const insertReference = db.prepare(`
  INSERT INTO reference_library(url,canonical_url,title,note,visibility,source_name,tags,created_at,updated_at)
  VALUES(?,?,?,?,?, '原站', '["检索"]', '2025-01-01', '2025-01-01')
`);
const url = "https://example.com/query";
const ref = Number(insertReference.run(url, url, "数据库检索", "保密备注", "public").lastInsertRowid);
const hidden = Number(insertReference.run(url + "/hidden", url + "/hidden", "隐藏收藏", "查询", "private").lastInsertRowid);
db.prepare(
  "INSERT INTO article_reference_archives(canonical_url,url,reader_text,captured_at,updated_at) VALUES(?,?,?,?,?)",
).run(url, url, '一篇归档正文 "测试" 电脑应用', "today", "today");
db.prepare(
  "INSERT INTO reference_annotations(reference_id,content_hash,start_offset,quote,note,created_at) VALUES(?,?,?,?,?,?)",
).run(ref, "v1", 0, "原文摘录", "私人批注", "today");
for (const [type, id] of [
  ["post", post.id],
  ["post", draft.id],
  ["reference", ref],
  ["reference", hidden],
  ["work", work.id],
  ["life_event", event.id],
  ["github_repository", repo.id],
])
  setItemTopics(type, id, [topic, privateTopic]);
setItemTopics("moment", moment.id, [privateTopic]);

test("public timeline includes selected material and excludes private rows and topics", () => {
  const result = queryPublicLife({});
  assert.equal(result.total, 5);
  assert.equal(result.items.filter((x) => x.type === "post").length, 1);
  assert.equal(
    result.items.some((x) => x.type === "moment"),
    false,
  );
  assert.equal(queryPublicLife({ topic: slug }).total, 5);
  assert.equal(queryPublicLife({ topic: hiddenSlug }).total, 0);
  assert.equal(queryPublicLife({ topic: slug, type: "post" }).total, 1);
  assert.equal(queryPublicLife({ q: "未发布文章" }).total, 0);
  assert.equal(queryPublicLife({ q: "隐藏收藏" }).total, 0);
  assert.equal(queryPublicLife({ q: "私人研究" }).total, 0);
  assert.equal(queryPublicLife({ q: "查询" }).total, 1);
  assert.doesNotMatch(JSON.stringify(result), /未发布文章|私人研究|隐藏收藏|保密备注|私人批注|原文摘录|归档正文/);
});

test("private search includes notes, annotations, archived text, topics and short Chinese phrases", () => {
  for (const q of ["保密备注", "私人批注", "原文摘录", "归档正文", '"测试"', "电脑", "检索", "保"]) {
    const result = queryKnowledge({ q, type: "reference" });
    assert.equal(result.items[0]?.id, ref, q);
    if (q !== "检索") assert.equal(queryPublicLife({ q }).total, 0, q);
  }
  assert.equal(queryKnowledge({ q: "私人研究" }).total, 8);
  assert.equal(queryKnowledge({ q: "数据库与编程", type: "post" }).total, 2);
  assert.equal(queryKnowledge({ q: "中文数据库检索" }).items[0].id, post.id);
  assert.equal(queryKnowledge({ tag: "检索", topic }).total, 2);
  assert.equal(queryKnowledge({ q: "查询" }).items[0].title, "查询");
});

test("pagination is stable and topic memberships cannot duplicate a result", () => {
  const first = queryPublicLife({ limit: 2 });
  const next = queryPublicLife({ limit: 2, page: 2 });
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 2);
  assert.equal(next.items.length, 2);
  assert.equal(new Set([...first.items, ...next.items].map((x) => x.type + ":" + x.id)).size, 4);
  assert.equal(queryPublicLife({ limit: 2, page: 3 }).hasMore, false);
  assert.equal(queryPublicLife({ page: 999 }).items.length, 0);
  assert.equal(queryPublicLife({ type: "not-a-type" }).total, 0);
});

test("public note searches, excerpts and featured items use the published snapshot only", () => {
  const id = Number(
    db
      .prepare(
        `
    INSERT INTO notes(title,markdown,tags,created_at,updated_at,published_title,published_markdown,published_at)
    VALUES('私有草稿','私人草稿正文','["私人标签"]','2025-01-01','2025-03-01','公开笔记','公开正文','2025-02-01')
  `,
      )
      .run().lastInsertRowid,
  );
  setItemTopics("note", id, [topic]);
  db.prepare("UPDATE knowledge_items SET featured_order=1,starred=1 WHERE type='note' AND item_id=?").run(id);
  const { items, featured } = queryPublicLife({ limit: 50 });
  const note = items.find((row) => row.type === "note");
  assert.equal(note.title, "公开笔记");
  assert.equal(note.excerpt, "公开正文");
  assert.equal(note.time, "2025-02-01");
  assert.equal(note.inbox, 0);
  assert.equal(note.starred, 0);
  assert.deepEqual(note.tags, []);
  assert.deepEqual(featured, [note]);
  assert.equal(queryPublicLife({ q: "公开正文" }).total, 1);
  assert.equal(queryPublicLife({ q: "私人草稿" }).total, 0);
  assert.equal(queryPublicLife({ q: "私人标签" }).total, 0);
  assert.equal(queryKnowledge({ q: "私人草稿" }).total, 1);
  assert.equal(queryKnowledge({ q: "私人标签" }).total, 1);
  assert.equal(queryKnowledge({ view: "starred", type: "note" }).total, 1);
  db.prepare("UPDATE notes SET published_at=NULL WHERE id=?").run(id);
  assert.equal(queryPublicLife({ type: "note" }).total, 0);
  assert.deepEqual(queryPublicLife({}).featured, []);
  db.prepare("DELETE FROM notes WHERE id=?").run(id);
  assert.equal(queryKnowledge({ q: "私人草稿" }).total, 0);
});

test("independent views and featured visibility follow state changes", () => {
  db.prepare("UPDATE knowledge_items SET archived=1,starred=1 WHERE type='reference' AND item_id=?").run(ref);
  assert.equal(queryKnowledge({ view: "archived", type: "reference" }).total, 1);
  assert.equal(queryKnowledge({ view: "all", type: "reference" }).total, 2);
  assert.equal(queryKnowledge({ view: "inbox", type: "reference" }).total, 1);
  assert.equal(queryKnowledge({ view: "unread", type: "reference" }).total, 1);
  assert.equal(queryPublicLife({ type: "reference" }).total, 1);
  db.prepare("UPDATE knowledge_items SET featured_order=1 WHERE type='reference' AND item_id=?").run(ref);
  db.prepare("UPDATE reference_library SET visibility='private' WHERE id=?").run(ref);
  assert.deepEqual(queryPublicLife({}).featured, []);
  assert.equal(queryPublicLife({ type: "reference" }).total, 0);
  assert.equal(queryKnowledge({ q: "私人批注" }).items[0].excerpt, "私人批注");
  assert.match(queryKnowledge({ q: "归档正文" }).items[0].excerpt, /归档正文/);
  db.prepare("UPDATE reference_annotations SET note='新的批记' WHERE reference_id=?").run(ref);
  assert.equal(queryKnowledge({ q: "私人批注" }).total, 0);
  assert.equal(queryKnowledge({ q: "新的批记" }).total, 1);
  db.prepare("UPDATE knowledge_items SET in_life=1 WHERE type='moment' AND item_id=?").run(moment.id);
  assert.equal(queryPublicLife({ type: "moment" }).total, 1);
  assert.equal(queryPublicLife({ topic: slug, type: "moment" }).total, 0);
});

test("direct lookup finds archived items outside the current page and rejects tombstones", () => {
  const uuid = db.prepare("SELECT uuid FROM knowledge_items WHERE type='reference' AND item_id=?").pluck().get(ref);
  assert.equal(queryKnowledgeItem(uuid).archived, 1);
  assert.equal(queryKnowledgeItem(uuid).read, 0);
  db.prepare("UPDATE reference_library SET status='read' WHERE id=?").run(ref);
  assert.equal(queryKnowledgeItem(uuid).read, 1);
  db.prepare("DELETE FROM reference_library WHERE id=?").run(ref);
  assert.equal(queryKnowledgeItem(uuid), undefined);
  assert.equal(queryKnowledgeItem("missing"), undefined);
});
