import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-admin-sort-"));
process.env.BLOG_DB_PATH = path.join(dir, "test.db");
process.env.BLOG_ROOT = dir;
const { db, createPost, listAllPosts, countAllPosts } = await import("../src/lib/db.ts");
test.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("admin sorting is whitelisted, paginated, filtered and preserves the default", () => {
  const a = createPost({ title: "Alpha", content: "needle", status: "draft" });
  const b = createPost({ title: "Beta", content: "needle", status: "draft" });
  const c = createPost({ title: "Charlie", content: "needle", status: "published" });
  const update = db.prepare("UPDATE posts SET created_at = ?, updated_at = ? WHERE id = ?");
  update.run("2026-01-01", "2026-03-01", a.id);
  update.run("2026-02-01", "2026-01-01", b.id);
  update.run("2026-03-01", "2026-02-01", c.id);
  const ids = options => listAllPosts(options).map(post => post.id);
  assert.deepEqual(ids(), [c.id, b.id, a.id]);
  assert.deepEqual(ids({ sort: "updated" }), [a.id, c.id, b.id]);
  assert.deepEqual(ids({ sort: "title" }), [a.id, b.id, c.id]);
  assert.deepEqual(ids({ sort: "updated", status: "draft", search: "needle", limit: 1, offset: 1 }), [b.id]);
  assert.equal(countAllPosts({ status: "draft", search: "needle" }), 2);
  assert.deepEqual(ids({ sort: "title; DROP TABLE posts" }), [c.id, b.id, a.id]);
});
