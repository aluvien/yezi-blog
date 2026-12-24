import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-moment-feed-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db, setSiteSettings, getPublishedPostNeighbors, listPosts } = await import("../src/lib/db.ts");
const { GET: feed } = await import("../src/app/api/moments/feed/route.ts");
const { GET: comments } = await import("../src/app/api/moments/[id]/comments/route.ts");
const get = (query = "") => feed(new Request("http://localhost/api/moments/feed?" + query));
const read = async (query) => get(query).json();
const byId = (item) => item.id;
const replies = (id) => comments(new Request("http://localhost/"), { params: Promise.resolve({ id: String(id) }) });

test.before(() => {
  setSiteSettings({ author_name: "小叶", classic_show_comments: "1", classic_show_interactions: "1" });
  const add = db.prepare("INSERT INTO moments (content, tags, location, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  db.transaction(() => {
    for (let id = 1; id <= 67; id++) {
      // Several rows share a timestamp, including across page boundaries.
      const time = id <= 42 ? "2025-05-05T12:00:00Z" : "2024-06-06T00:00:00Z";
      add.run(id === 63 ? "末尾雪景 100%_A" : "普通絮语", id === 63 ? '["远行"]' : "[]", id === 63 ? "郑州" : "", time, time);
    }
    for (const status of ["approved", "pending"]) {
      db.prepare("INSERT INTO comments (target_type,target_id,nickname,email,content,ip,status,created_at) VALUES ('moment',63,'访客','secret@example.org',?,'private-ip',?,'2025-07-01')").run(status + "-message", status);
    }
  })();
});
test.after(() => { db.close(); fs.rmSync(root, { recursive: true, force: true }); });

test("moment pages are bounded, stable across ties and unaffected by new content at the front", async () => {
  const first = await read();
  assert.equal(first.total, 67);
  assert.equal(first.items.length, 20);
  assert.equal(first.hasNewer, false);
  assert.equal(first.hasOlder, true);
  db.prepare("INSERT INTO moments (content, created_at, updated_at) VALUES ('较新','2026-01-01','2026-01-01')").run();
  try {
    const ids = first.items.map(byId);
    let page = first;
    while (page.hasOlder) {
      page = await read("older=" + ids.at(-1));
      assert.ok(page.items.length > 0 && page.items.length <= 20);
      ids.push(...page.items.map(byId));
      assert.ok(ids.length <= 67);
    }
    assert.deepEqual(ids, Array.from({ length: 67 }, (_, i) => i + 1));
  } finally { db.exec("DELETE FROM moments WHERE id > 67"); }
});

test("an old anchor opens a bounded window with no gaps when scrolling either way", async () => {
  const page = await read("anchor=41");
  assert.equal(page.items[10].id, 41);
  assert.ok(page.hasOlder && page.hasNewer);
  const newer = await read("newer=" + page.items[0].id);
  const older = await read("older=" + page.items.at(-1).id);
  assert.equal(newer.items.at(-1).id, 30);
  assert.equal(older.items[0].id, 51);
  assert.ok(!older.hasOlder);
  assert.deepEqual(await read("anchor=987654"), await read());
});

test("year and literal searches cover unloaded records, tags and locations", async () => {
  for (const q of ["雪", "#远行", "郑州", "%_a"]) {
    const match = await read(new URLSearchParams({ q, year: "2024" }));
    assert.deepEqual(match.items.map(byId), [63]);
    assert.equal(match.items[0].commentCount, 1);
    assert.ok(!JSON.stringify(match).includes("approved-message"));
  }
  assert.equal((await read("year=2025&q=雪")).total, 0);
  assert.equal((await read("year=2024")).total, 25);
  assert.equal((await read("year=2024&older=62")).items.length, 5);
  assert.equal((await read("q=小叶")).total, 67);
  assert.equal((await read("year=2024&anchor=63")).items[10].id, 63);
  for (const params of ["year=x", "older=-1", "newer=1&older=2", "anchor=1.5"]) {
    assert.equal(get(params).status, 400);
  }
});

test("comment details are on demand, approved only and respect interaction settings", async () => {
  const response = await replies(63);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const rows = await response.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].content, "approved-message");
  assert.doesNotMatch(JSON.stringify(rows), /secret@example|private-ip|pending-message/);
  assert.equal((await replies(9999)).status, 404);
  for (const key of ["classic_show_interactions", "classic_show_comments"]) {
    setSiteSettings({ [key]: "0" });
    try {
      assert.equal((await replies(63)).status, 404);
      assert.equal((await read("q=雪")).items[0].commentCount, 0);
    } finally { setSiteSettings({ [key]: "1" }); }
  }
});

test("post neighbors match published list order even with ties, drafts and deleted rows", () => {
  const add = db.prepare("INSERT INTO posts(title, slug, created_at, updated_at, status) VALUES (?, ?, ?, '2026-01-01', ?)");
  for (const [i, time] of ["2025", "2026", "2025", "2025", "2024"].entries()) {
    add.run("随笔" + i, "note-" + i, time, i === 2 ? "draft" : "published");
  }
  for (let pass = 0; pass < 2; pass++) {
    const posts = listPosts();
    const link = post => post && { title: post.title, slug: post.slug };
    posts.forEach((post, i) => assert.deepEqual(getPublishedPostNeighbors(post), {
      previousPost: link(posts[i - 1]), nextPost: link(posts[i + 1]),
    }));
    db.prepare("DELETE FROM posts WHERE slug = 'note-0'").run();
  }
});
