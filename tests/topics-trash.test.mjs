import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-knowledge-"));
process.env.BLOG_ROOT = tempRoot;
process.env.BLOG_DB_PATH = path.join(tempRoot, "data", "blog.db");
const lib = await import("../src/lib/db.ts");
const { db } = lib;
const { listTopics, publicTopics, browsePublicTopic, browseLibrary, saveTopic, removeTopic, setItemTopics, topicIdsFor } =
  await import("../src/lib/db/topics.ts");
const { recoverContent, listTrash } = await import("../src/lib/db/content-trash.ts");
test.after(() => {
  db.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
});
const snap = {
  title: "私藏",
  url: "https://example.com/abc",
  canonicalUrl: "https://example.com/abc",
  cover: "https://example.com/abc.png",
  source: "私人阅读",
  author: "",
  publishedAt: "",
  description: "",
  summary: "",
  keyPoints: [],
};
const reference = lib.upsertReferenceLibrarySnapshot(snap, { category: "我的分组" });
const post = lib.createPost({ title: "已发布", slug: "yes", content: "编程", status: "published", tags: ["博客"] });
const draft = lib.createPost({ title: "私有草稿", slug: "no", content: "未公开", status: "draft" });
const moment = lib.createMoment({ content: "絮语" });
const event = lib.createLifeEvent({
  title: "节点",
  occurred_at: "2026-01-01",
  content: "节点",
  date_precision: "day",
  source_type: "moment",
  source_moment_id: moment.id,
});
const work = lib.createWork({ title: "作品" });
const repo = lib.registerGithubRepository({
  owner: "yezi",
  name: "abc",
  fullName: "yezi/abc",
  repoUrl: "https://github.com/yezi/abc",
});
const topic = saveTopic("Programming", "public", 1);

test("public topic and metadata only expose eligible items across all six types", () => {
  assert.equal(reference.visibility, "private");
  assert.equal(lib.isKnownArticleReferenceCover(snap.cover), false);
  for (const [type, item] of [
    ["post", post],
    ["post", draft],
    ["moment", moment],
    ["life_event", event],
    ["work", work],
    ["github_repository", repo],
    ["reference", reference],
  ])
    setItemTopics(type, item.id, [topic, topic]);
  assert.equal(listTopics()[0].count, 7);
  assert.equal(browseLibrary({ topic, membersOnly: true }).items.length, 7);
  assert.equal(browsePublicTopic("programming", "", 1, 12).total, 5);
  assert.equal(browsePublicTopic("programming", "post", 1, 12).items.length, 1);
  assert.equal(browsePublicTopic("programming", "reference", 1, 12).items.length, 0);
  assert.deepEqual(lib.listReferenceLibraryCategories(true), []);
  lib.updateReferenceLibraryCollection(reference.id, { note: "下次重装", favorite: true });
  assert.equal(browseLibrary({ keyword: "重装" }).items.length, 1);
  assert.equal(lib.countReferenceLibrary({ keyword: "重装", fullText: true }), 1);
  assert.equal(lib.countReferenceLibrary({ keyword: "重装", visibility: "public" }), 0);
  db.prepare(
    "INSERT INTO article_reference_archives(canonical_url,url,reader_text,captured_at,updated_at) VALUES(?,?,?,?,?)",
  ).run(snap.url, snap.url, '操作系统安装教程 "hello"', "today", "today");
  for (const keyword of ["操作", "操作系统", '"hello"']) {
    assert.equal(browseLibrary({ keyword }).items.length, 1);
    assert.equal(lib.countReferenceLibrary({ keyword, fullText: true }), 1);
  }
  db.prepare("UPDATE article_reference_archives SET reader_text=?").run("阅读缓存更新");
  assert.equal(lib.countReferenceLibrary({ keyword: "操作系统", fullText: true }), 0);
  assert.equal(lib.countReferenceLibrary({ keyword: "缓存更新", fullText: true }), 1);
  lib.updateReferenceSharing(reference.id, "public", "值得一读");
  assert.equal(lib.countReferenceLibrary({ keyword: "缓存更新", visibility: "public" }), 0);
  assert.equal(lib.isKnownArticleReferenceCover(snap.cover), true);
  const results = browsePublicTopic("programming", "", 1, 12);
  assert.equal(results.total, 6);
  assert.equal(results.items.find((x) => x.type === "reference").recommendation, "值得一读");
  assert.equal(JSON.stringify(results).includes("下次重装"), false);
  assert.equal(lib.countReferenceLibrary({ keyword: "重装", visibility: "public" }), 0);
  db.prepare("UPDATE github_repositories SET visibility='private' WHERE id=?").run(repo.id);
  assert.equal(browsePublicTopic("programming", "github_repository", 1, 12).items.length, 0);
  assert.equal(
    lib.listLifeFeedPage(30, 0).some((x) => x.type === "github_repository"),
    false,
  );
  lib.updateReferenceSharing(reference.id, "private");
  assert.equal(
    lib.listLifeFeedPage(30, 0).some((x) => x.type === "reference"),
    false,
  );
  assert.equal(lib.isKnownArticleReferenceCover(snap.cover), false);
});
test("renaming retains slug, merge deduplicates and deleting topics retains sources", () => {
  saveTopic("编程", "private", 0, topic);
  assert.deepEqual(publicTopics(), []);
  assert.equal(browsePublicTopic("programming", "", 1, 12).total, 0);
  assert.equal(listTopics()[0].slug, "programming");
  const other = saveTopic("知识", "private", 2);
  setItemTopics("reference", reference.id, [other, topic]);
  removeTopic(other, topic);
  assert.deepEqual(topicIdsFor("reference", reference.id), [topic]);
  assert.equal(lib.getReferenceLibraryItem(reference.id).note, "下次重装");
});
test("trash restores membership, notes, annotations, source links and post history atomically", () => {
  db.prepare("INSERT INTO reference_reading VALUES(?,?,?,?)").run(reference.id, "v1", 0.5, "today");
  db.prepare(
    "INSERT INTO reference_annotations(reference_id,content_hash,start_offset,quote,note,created_at) VALUES(?,?,?,?,?,?)",
  ).run(reference.id, "v1", 0, "text", "mark", "today");
  db.prepare("INSERT INTO editor_revisions(draft_key,post_id,payload,saved_at) VALUES(?,?,?,?)").run(
    "post:" + post.id,
    post.id,
    "{}",
    "today",
  );
  lib.addReferenceRelation({ reference_id: reference.id, target_type: "post", target_id: post.id });
  lib.deletePost(post.id);
  assert.equal(lib.getPost(post.id), undefined);
  assert.equal(recoverContent(listTrash(1)[0].id), true);
  assert.equal(lib.getPost(post.id).title, post.title);
  assert.equal(db.prepare("SELECT count(*) n FROM editor_revisions").get().n, 1);
  assert.deepEqual(topicIdsFor("post", post.id), [topic]);
  lib.deleteMoment(moment.id);
  assert.equal(lib.getLifeEvent(event.id).source_moment_id, null);
  recoverContent(listTrash(1)[0].id);
  assert.equal(lib.getLifeEvent(event.id).source_moment_id, moment.id);
  lib.deleteReferenceLibraryMany([reference.id]);
  const deleted = listTrash(1)[0];
  assert.equal(lib.getReferenceLibraryItem(reference.id), undefined);
  recoverContent(deleted.id);
  assert.equal(lib.getReferenceLibraryItem(reference.id).visibility, "private");
  assert.equal(db.prepare("SELECT note FROM reference_annotations").get().note, "mark");
  assert.equal(db.prepare("SELECT progress FROM reference_reading").get().progress, 0.5);
  assert.equal(lib.listRelationsForReference(reference.id).length, 1);
  assert.deepEqual(listTrash(1), []);
  lib.deleteReferenceLibrary(reference.id);
  const duplicate = lib.upsertReferenceLibrarySnapshot(snap);
  assert.throws(() => recoverContent(listTrash(1)[0].id), /UNIQUE/);
  assert.equal(listTrash(1).length, 1);
  assert.equal(lib.getReferenceLibraryItem(duplicate.id).title, snap.title);
});
