import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { homeFonts } from "../src/lib/home-fonts.ts";
import { lifeFonts, lifeFontGroups, warmLifeFonts } from "../src/lib/life-fonts.ts";
import { homeFontCharacters } from "../src/lib/font-styles.generated.ts";

const empty = { featured: [], items: [], topics: [] };
const page = {
  featured: [{ title: "江南", recommendation: "旧书" }],
  items: [{ title: "春山", source: "茶馆", recommendation: "白云" }],
  topics: [{ name: "旅行" }],
};

function isolatedRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-life-font-"));
  const oldRoot = process.env.BLOG_ROOT;
  const oldDb = process.env.BLOG_DB_PATH;
  const oldReadOnly = process.env.BLOG_BUILD_READONLY;
  process.env.BLOG_ROOT = root;
  process.env.BLOG_DB_PATH = path.join(root, "data/blog.db");
  delete process.env.BLOG_BUILD_READONLY;
  t.after(() => {
    for (const [key, value] of Object.entries({
      BLOG_ROOT: oldRoot,
      BLOG_DB_PATH: oldDb,
      BLOG_BUILD_READONLY: oldReadOnly,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  return path.join(root, "data", "home-fonts");
}

async function ready(render, isReady) {
  const until = Date.now() + 12_000;
  for (;;) {
    const result = await render();
    if (!globalThis.yeziFontJob && isReady(result)) return result;
    assert.ok(Date.now() < until, "font generation timed out");
    await delay(35);
  }
}

test("public life glyph groups are bounded, sorted and independent by face", () => {
  const groups = lifeFontGroups({}, page);
  assert.ok(groups["noto-serif-sc-600"].includes("春"));
  assert.ok(groups["noto-serif-sc-400"].includes("江"));
  assert.ok(groups["lxgw-wenkai-lite"].includes("茶"));
  const mixed = lifeFontGroups({}, { ...empty, items: [{ title: "用 App 整理笔记～" }] });
  assert.ok(mixed["noto-serif-sc-600"].includes("A"));
  assert.ok(mixed["noto-serif-sc-600"].includes("↗"));
  assert.ok(mixed["noto-serif-sc-600"].includes("·"));
  assert.ok(!mixed["noto-serif-sc-600"].includes("～"));
  const large = lifeFontGroups(
    {},
    {
      featured: [{ title: homeFontCharacters, recommendation: homeFontCharacters.slice(100) }],
      items: Array.from({ length: 15 }, (_, i) => ({
        title: homeFontCharacters.slice(i * 90),
        source: homeFontCharacters.slice(i * 40),
      })),
      topics: Array.from({ length: 40 }, (_, i) => ({ name: homeFontCharacters.slice(i * 32) })),
    },
  );
  for (const glyphs of Object.values(large)) {
    assert.equal(glyphs.length, 192);
    assert.equal([...new Set(glyphs)].sort().join(""), glyphs);
  }
});

test("home and life share one worker, retain independent versions and reuse existing faces", async (t) => {
  const directory = isolatedRoot(t);
  const cards = [{ type: "post", value: { title: "秋水", excerpt: "文章", category: "随笔" } }];
  process.env.BLOG_BUILD_READONLY = "true";
  assert.deepEqual(lifeFonts({}, page), { css: "", hrefs: [] });
  assert.equal(fs.existsSync(directory), false);
  delete process.env.BLOG_BUILD_READONLY;
  homeFonts({}, cards);
  const first = globalThis.yeziFontJob;
  assert.ok(first);
  for (let i = 0; i < 50; i++) {
    lifeFonts({}, page);
    homeFonts({}, cards);
  }
  assert.equal(globalThis.yeziFontJob, first);
  assert.equal(globalThis.yeziFontPending.size, 1);
  const original = await ready(
    () => lifeFonts({}, page),
    ({ hrefs }) => hrefs.length === 3,
  );
  assert.equal(globalThis.yeziFontPending, undefined);
  assert.equal(fs.readdirSync(directory).length, 6);
  const homeCss = homeFonts({}, cards);
  for (const href of original.hrefs) {
    assert.match(href, /^\/fonts\/home\/[a-f0-9]{24}\/[a-z0-9-]+\.woff2$/);
    assert.ok(original.css.includes(href));
    assert.ok(!homeCss.includes(href));
    const file = path.join(directory, href.slice("/fonts/home/".length));
    assert.equal(fs.readFileSync(file).toString("ascii", 0, 4), "wOF2");
  }
  assert.deepEqual(lifeFonts({}, page), original);
  assert.equal(globalThis.yeziFontJob, undefined);
  const changed = { ...page, items: [{ ...page.items[0], title: "孤舟" }] };
  const partial = lifeFonts({}, changed);
  assert.deepEqual(partial.hrefs, original.hrefs.slice(1));
  const next = await ready(
    () => lifeFonts({}, changed),
    ({ hrefs }) => hrefs.length === 3,
  );
  assert.notEqual(next.hrefs[0], original.hrefs[0]);
  assert.deepEqual(next.hrefs.slice(1), original.hrefs.slice(1));
  assert.deepEqual(lifeFonts({}, page), original);
  assert.equal(homeFonts({}, cards), homeCss);
  assert.equal(fs.readdirSync(directory).length, 7);
});

test("prewarming uses only published notes and public topics, including after a private edit", async (t) => {
  isolatedRoot(t);
  const { db } = await import("../src/lib/db/core.ts");
  t.after(() => db.close());
  const stamp = "2026-12-23T12:00:00.000Z";
  const note = db.prepare(
    "INSERT INTO notes(title,markdown,created_at,updated_at,published_title,published_markdown,published_at) VALUES(?,?,?,?,?,?,?)",
  );
  note.run("秘密", "秘密", stamp, stamp, "青山", "青山", stamp);
  note.run("密林", "密林", stamp, stamp, "", "", null);
  db.prepare("INSERT INTO topics(name,slug,visibility) VALUES('海风','sea','public'),('森林','forest','private')").run();
  const expected = lifeFonts({}, { ...empty, items: [{ title: "青山" }], topics: [{ name: "海风" }] });
  assert.equal(expected.hrefs.length, 0);
  const result = await ready(warmLifeFonts, ({ hrefs }) => hrefs.length === 3);
  assert.deepEqual(result, lifeFonts({}, { ...empty, items: [{ title: "青山" }], topics: [{ name: "海风" }] }));
  db.prepare("UPDATE notes SET title='远方', markdown='远方' WHERE id=1").run();
  assert.deepEqual(await warmLifeFonts(), result);
  db.prepare("UPDATE notes SET published_title='秋水' WHERE id=1").run();
  const changed = await ready(warmLifeFonts, ({ hrefs }) => hrefs.length === 3);
  assert.notEqual(changed.hrefs[0], result.hrefs[0]);
  assert.deepEqual(changed.hrefs.slice(1), result.hrefs.slice(1));
});
