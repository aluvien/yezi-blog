import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-search-route-"));
process.env.BLOG_ROOT = tmpDir;
process.env.BLOG_DB_PATH = path.join(tmpDir, "blog.db");
process.env.TRUST_PROXY = "false";

const { createPost, createMoment, db } = await import("../src/lib/db.ts");
const { GET: searchGet } = await import("../src/app/api/v1/search/route.ts");

test.after(() => {
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("search suggestions keep scopes private and leave the legacy response intact", async () => {
  const { GET: searchGet } = await import("../src/app/api/v1/search/route.ts?contract");
  const post = createPost({ title: "春天笔记", content: "完整正文", status: "published" });
  createPost({ title: "春天草稿", content: "不对外展示", status: "draft" });
  const moment = createMoment({ content: "春天到了" });
  const read = async (options) => {
    const request = new Request("https://yezi.test/api/v1/search?q=春天" + options);
    return searchGet(request).json();
  };
  const original = await read("");
  assert.equal(original.data.length, 2);
  assert.equal(original.data.find(x => x.type === "post").item.content, "完整正文");
  const posts = await read("&view=suggestions&type=post");
  assert.equal(posts.meta.total, 1);
  assert.deepEqual(posts.data, [{ id: post.id, type: "post", title: "春天笔记", slug: post.slug, date: post.created_at.slice(0, 10) }]);
  assert.deepEqual((await read("&type=moment")).data.map(x => x.item.id), [moment.id]);
  const suggestions = await read("&view=suggestions");
  assert.equal(suggestions.data.length, 2);
  assert.ok(!JSON.stringify(suggestions).includes("草稿"));
  assert.ok(suggestions.data.every(x => !("content" in x) && !("metrics" in x)));
});

test("public search rate-limits repeated anonymous requests", () => {
  createPost({ title: "搜索限频", content: "搜索接口测试内容", status: "published" });
  const request = () => new Request("https://yezi.test/api/v1/search?q=%E6%90%9C%E7%B4%A2");
  for (let index = 0; index < 60; index += 1) {
    assert.equal(searchGet(request()).status, 200);
  }
  assert.equal(searchGet(request()).status, 429);
});
