import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { homeFontGroups, homeFonts } from "../src/lib/home-fonts.ts";
import { fontSourceVersions, homeFontCharacters } from "../src/lib/font-styles.generated.ts";

test("home font plans use visible cards, bounded glyph sets and stable ordering", () => {
  const cards = [
    { type: "post", value: { title: "春山", excerpt: "花开花落", category: "田野" } },
    { type: "moment", value: { content: "鲸鱼" } },
  ];
  const plan = homeFontGroups({ classic_home_intro: "你好" }, cards);
  assert.ok(plan["noto-serif-sc-400"].includes("你"));
  assert.ok(plan["noto-serif-sc-600"].includes("春"));
  assert.ok(plan["lxgw-wenkai-lite"].includes("鱼"));
  assert.ok(!homeFontGroups({ classic_home_include_bits: "0" }, cards)["lxgw-wenkai-lite"].includes("鱼"));
  for (const text of Object.values(plan)) assert.equal([...new Set(text)].sort().join(""), text);
  const large = homeFontGroups({ classic_home_intro: homeFontCharacters }, [
    { type: "post", value: { title: homeFontCharacters, excerpt: homeFontCharacters } },
  ]);
  assert.deepEqual(Object.values(large).map(text => text.length), [192, 128, 96]);
});


function makePlans(settings, cards) {
  return Object.entries(homeFontGroups(settings, cards)).filter(([, text]) => text).map(([face, text]) => ({
    face,
    text,
    key: createHash("sha256").update("v4:" + fontSourceVersions[face] + ":" + face + ":" + text).digest("hex").slice(0, 24),
  }));
}

function runWorker(directory, faces, protectedKeys = faces.map(({ key }) => key)) {
  const result = spawnSync(process.execPath, ["--liftoff-only", "runtime/home-fonts.mjs", directory], {
    input: JSON.stringify({ version: 2, faces, protected: protectedKeys }), encoding: "utf8", timeout: 10_000,
  });
  assert.equal(result.status, 0, result.stderr);
}

test("faces have independent versions and available faces still render while another is missing", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-home-fonts-"));
  const previousRoot = process.env.BLOG_ROOT;
  const previousReadonly = process.env.BLOG_BUILD_READONLY;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.BLOG_ROOT;
    else process.env.BLOG_ROOT = previousRoot;
    if (previousReadonly === undefined) delete process.env.BLOG_BUILD_READONLY;
    else process.env.BLOG_BUILD_READONLY = previousReadonly;
    fs.rmSync(root, { recursive: true, force: true });
  });
  process.env.BLOG_ROOT = root;
  process.env.BLOG_BUILD_READONLY = "true";
  const directory = path.join(root, "data/home-fonts");
  const settings = { site_name: "叶子", classic_home_intro: "你好", author_name: "声音" };
  const cards = [{ type: "post", value: { title: "春山", excerpt: "花开花落", category: "田野" } }];
  const initial = makePlans(settings, cards);
  runWorker(directory, initial);
  const files = initial.map(({ key, face }) => path.join(directory, key, face + ".woff2"));
  const original = files.map(file => fs.readFileSync(file));
  for (const data of original) {
    assert.equal(data.toString("ascii", 0, 4), "wOF2");
    assert.equal(data.readUInt32BE(8), data.length);
    assert.equal(data.length % 4, 0);
  }

  const changed = [{ ...cards[0], value: { ...cards[0].value, title: "秋风" } }];
  const next = makePlans(settings, changed);
  assert.equal(initial[0].key, next[0].key);
  assert.equal(initial[1].key, next[1].key);
  assert.notEqual(initial[2].key, next[2].key);
  let css = homeFonts(settings, changed);
  assert.ok(css.includes(initial[0].key));
  assert.ok(css.includes(initial[1].key));
  assert.ok(!css.includes(next[2].key));
  runWorker(directory, [next[2]], next.map(({ key }) => key));
  css = homeFonts(settings, changed);
  assert.ok(css.includes(next[2].key));
  assert.deepEqual(fs.readFileSync(files[0]), original[0]);
  assert.deepEqual(fs.readFileSync(files[1]), original[1]);

  fs.unlinkSync(files[0]);
  css = homeFonts(settings, cards);
  assert.ok(!css.includes(initial[0].key));
  assert.ok(css.includes(initial[1].key));
  assert.ok(css.includes(initial[2].key));
  runWorker(directory, [initial[0]], initial.map(({ key }) => key));
  assert.deepEqual(fs.readFileSync(files[0]), original[0]);
});

test("concurrent workers publish the same version safely", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-home-fonts-race-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plans = makePlans({ site_name: "叶子", author_name: "声音" }, []);
  const input = JSON.stringify({ version: 2, faces: plans, protected: plans.map(({ key }) => key) });
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--liftoff-only", "runtime/home-fonts.mjs", dir], {
      stdio: ["pipe", "ignore", "pipe"],
    });
    let errors = "";
    child.stderr.on("data", chunk => { errors += chunk; });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(errors)));
    child.stdin.end(input);
  });
  await Promise.all([run(), run()]);
  for (const { key, face } of plans) {
    const data = fs.readFileSync(path.join(dir, key, face + ".woff2"));
    assert.equal(data.toString("ascii", 0, 4), "wOF2");
  }
  assert.equal(fs.readdirSync(dir).length, plans.length);
});

test("cleanup preserves active, recently used, legacy and unrelated files", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-home-fonts-retention-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const face = "lxgw-wenkai-lite";
  const keys = Array.from({ length: 8 }, (_, i) => i.toString(16).repeat(24));
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
  for (const key of keys) {
    const folder = path.join(dir, key);
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, ".yezi-font-v4"), face);
    fs.writeFileSync(path.join(folder, face + ".woff2"), "font");
    fs.utimesSync(folder, old, old);
  }
  // One version is active, one was accessed recently, one contains user data.
  const active = keys[0], recent = keys[1], unrelated = keys[2];
  fs.utimesSync(path.join(dir, recent), new Date(), new Date());
  fs.writeFileSync(path.join(dir, unrelated, "notes.txt"), "keep");
  fs.utimesSync(path.join(dir, unrelated), old, old);
  const legacy = "f".repeat(24);
  fs.mkdirSync(path.join(dir, legacy));
  fs.writeFileSync(path.join(dir, legacy, face + ".woff2"), "legacy");
  runWorker(dir, [], [active]);
  assert.ok(fs.existsSync(path.join(dir, active)));
  assert.ok(fs.existsSync(path.join(dir, recent)));
  assert.ok(fs.existsSync(path.join(dir, unrelated, "notes.txt")));
  assert.ok(fs.existsSync(path.join(dir, legacy, face + ".woff2")));
  assert.ok(keys.filter(key => fs.existsSync(path.join(dir, key))).length < keys.length);
});

test("rapid edits generate the latest content without a permanent process", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-home-fonts-update-"));
  const previousRoot = process.env.BLOG_ROOT;
  const previousReadonly = process.env.BLOG_BUILD_READONLY;
  const previousCallback = globalThis.refreshYeziHomeFonts;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.BLOG_ROOT;
    else process.env.BLOG_ROOT = previousRoot;
    if (previousReadonly === undefined) delete process.env.BLOG_BUILD_READONLY;
    else process.env.BLOG_BUILD_READONLY = previousReadonly;
    if (previousCallback === undefined) delete globalThis.refreshYeziHomeFonts;
    else globalThis.refreshYeziHomeFonts = previousCallback;
    fs.rmSync(root, { recursive: true, force: true });
  });
  process.env.BLOG_ROOT = root;
  delete process.env.BLOG_BUILD_READONLY;
  const settings = { site_name: "叶子", classic_home_intro: "你好", author_name: "声音" };
  const cards = [{ type: "post", value: { title: "春山", excerpt: "花开花落", category: "田野" } }];
  const changed = [{ ...cards[0], value: { ...cards[0].value, title: "秋风" } }];
  const plans = makePlans(settings, changed);
  globalThis.refreshYeziHomeFonts = () => homeFonts(settings, changed);
  homeFonts(settings, cards);
  homeFonts(settings, changed);
  const deadline = Date.now() + 5000;
  let css = "";
  do {
    await new Promise(resolve => setTimeout(resolve, 25));
    css = homeFonts(settings, changed);
  } while ((plans.some(({ key }) => !css.includes(key)) || globalThis.yeziFontJob) && Date.now() < deadline);
  for (const { key } of plans) assert.ok(css.includes(key));
  assert.equal(globalThis.yeziFontJob, undefined);
});
