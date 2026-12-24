import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const manifestUrl = "/fonts/subsets/warmup-123456789abc.json";
const fontNames = [
  "lxgw-wenkai-lite-common-000-000000000001.woff2",
  "noto-serif-sc-400-common-001-000000000002.woff2",
  "noto-serif-sc-600-ext-002-000000000003.woff2",
];
const compiled = ts.transpileModule(fs.readFileSync("src/lib/font-warmup.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function events(initial = {}) {
  const listeners = new Map();
  return Object.assign({
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    fire(type) { for (const callback of listeners.get(type) ?? []) callback(); },
  }, initial);
}

function harness({ shared, connection = { effectiveType: "4g" }, fetchOverride, url = manifestUrl } = {}) {
  let now = 1_000_000;
  let timerId = 0;
  const timers = new Map();
  const requests = [];
  const store = shared ?? new Map();
  const localStorage = {
    getItem(key) { return store.get(key) ?? null; },
    setItem(key, value) { store.set(key, value); },
  };
  const window = events();
  const document = events({ readyState: "complete", visibilityState: "visible", fonts: { ready: Promise.resolve() } });
  const network = connection && events(connection);
  let locked = false;
  const locks = {
    async request(_name, _options, callback) {
      if (locked) return callback(null);
      locked = true;
      try { return await callback({ name: "lock" }); }
      finally { locked = false; }
    },
  };
  const navigator = { connection: network, onLine: true, locks };
  const fetch = async (path, options) => {
    requests.push({ path, options });
    if (fetchOverride) return fetchOverride(path, options, requests.length);
    if (path === url) return {
      ok: true, redirected: false,
      async json() { return { common: fontNames.slice(0, 2), extended: fontNames.slice(2) }; },
    };
    return { ok: true, redirected: false, async arrayBuffer() { return new ArrayBuffer(1); } };
  };
  const compiledModule = { exports: {} };
  const context = vm.createContext({
    module: compiledModule, exports: compiledModule.exports,
    require(name) {
      if (name === "./font-warmup.generated") return { fontWarmupManifest: url };
      throw Error("Unexpected import " + name);
    },
    navigator, window, document, localStorage, fetch, AbortController,
    Date: class extends Date { static now() { return now; } },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { at: now + delay, callback }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  vm.runInContext(compiled, context);
  async function flush() { for (let i = 0; i < 30; i++) await Promise.resolve(); }
  async function advance(duration) {
    const target = now + duration;
    await flush();
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > target) break;
      now = next[1].at;
      timers.delete(next[0]);
      next[1].callback();
      await flush();
    }
    now = target;
    await flush();
  }
  return { start: compiledModule.exports.startFontWarmup, advance, requests, document, window, network, navigator, store, localStorage };
}

test("waits for complete page and quiet fonts, then downloads common and extended sequentially", async () => {
  const h = harness();
  h.document.readyState = "loading";
  const stop = h.start();
  await h.advance(10_000);
  assert.equal(h.requests.length, 0);
  h.document.fire("DOMContentLoaded");
  await h.advance(2_000);
  assert.equal(h.requests.length, 0);
  h.window.fire("load");
  await h.advance(1_999);
  assert.equal(h.requests.length, 0);
  await h.advance(1);
  assert.deepEqual(h.requests.map(r => r.path), [manifestUrl, "/fonts/subsets/" + fontNames[0]]);
  assert.equal(h.requests[1].options.cache, "force-cache");
  assert.equal(h.requests[1].options.credentials, "same-origin");
  assert.equal(h.requests[1].options.priority, "low");
  await h.advance(2_000);
  assert.deepEqual(h.requests.slice(1).map(r => r.path), fontNames.map(name => "/fonts/subsets/" + name));
  await h.advance(5_000);
  assert.equal(h.requests.length, 4);
  stop();
});

test("resumes successful progress, resets on manifest version change and expires it", async () => {
  const h = harness();
  const stop = h.start();
  await h.advance(2_000);
  stop();
  const h2 = harness({ shared: h.store });
  h2.start();
  await h2.advance(2_000);
  assert.equal(h2.requests.at(-1).path, "/fonts/subsets/" + fontNames[1]);
  const otherUrl = "/fonts/subsets/warmup-abcdefabcdef.json";
  const h3 = harness({ shared: h.store, url: otherUrl });
  h3.start();
  await h3.advance(2_000);
  assert.equal(h3.requests.at(-1).path, "/fonts/subsets/" + fontNames[0]);

  const stored = JSON.parse(h3.store.get("yezi-font-warmup-v1"));
  stored.updatedAt -= 25 * 60 * 60 * 1_000;
  h3.store.set("yezi-font-warmup-v1", JSON.stringify(stored));
  const h4 = harness({ shared: h3.store, url: otherUrl });
  h4.start();
  await h4.advance(2_000);
  assert.equal(h4.requests.at(-1).path, "/fonts/subsets/" + fontNames[0]);
});

test("aborts active downloads on interaction and resumes after a quiet interval", async () => {
  let firstFont = true;
  const h = harness({ fetchOverride(path, options) {
    if (path === manifestUrl) return { ok: true, async json() { return { common: fontNames.slice(0, 2), extended: fontNames.slice(2) }; } };
    if (firstFont) {
      firstFont = false;
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(Error("aborted"))));
    }
    return { ok: true, async arrayBuffer() { return new ArrayBuffer(1); } };
  } });
  const stop = h.start();
  await h.advance(2_000);
  h.window.fire("scroll");
  await h.advance(3_999);
  assert.equal(h.requests.length, 2);
  assert.equal(h.store.size, 0);
  await h.advance(1);
  assert.equal(h.requests.length, 3);
  assert.equal(h.requests[2].path, h.requests[1].path);
  stop();
  await h.advance(60_000);
  assert.equal(h.requests.length, 3);
});

test("respects limited connections and visibility; unknown connectivity does not download", async () => {
  const h = harness({ connection: { effectiveType: "3g" } });
  h.start();
  await h.advance(10_000);
  assert.equal(h.requests.length, 0);
  h.network.effectiveType = "4g";
  h.network.fire("change");
  await h.advance(2_000);
  assert.equal(h.requests.length, 2);
  h.document.visibilityState = "hidden";
  h.document.fire("visibilitychange");
  await h.advance(10_000);
  assert.equal(h.requests.length, 2);
  h.document.visibilityState = "visible";
  h.document.fire("visibilitychange");
  await h.advance(2_000);
  assert.equal(h.requests.length, 3);
  for (const connection of [null, { effectiveType: "4g", saveData: true }, { effectiveType: "4g", type: "cellular" }]) {
    const blocked = harness({ connection });
    blocked.start();
    await blocked.advance(20_000);
    assert.equal(blocked.requests.length, 0);
  }
});

test("failed fonts receive bounded retries without advancing progress", async () => {
  const h = harness({ fetchOverride(path) {
    if (path === manifestUrl) return { ok: true, async json() { return { common: fontNames.slice(0, 2), extended: fontNames.slice(2) }; } };
    return { ok: false };
  } });
  h.start();
  await h.advance(60_000);
  assert.equal(h.requests.length, 4);
  assert.equal(h.store.size, 0);
});

test("two active tabs serialize font requests and share the last completed index", async () => {
  let release;
  let holdFirst = true;
  const h = harness({ fetchOverride(path) {
    if (path === manifestUrl) return { ok: true, async json() { return { common: fontNames.slice(0, 2), extended: fontNames.slice(2) }; } };
    if (holdFirst) {
      holdFirst = false;
      return new Promise(resolve => { release = () => resolve({ ok: true, async arrayBuffer() { return new ArrayBuffer(1); } }); });
    }
    return { ok: true, async arrayBuffer() { return new ArrayBuffer(1); } };
  } });
  const stop1 = h.start();
  const stop2 = h.start();
  await h.advance(2_000);
  assert.equal(h.requests.filter(request => request.path.endsWith(".woff2")).length, 1);
  release();
  await h.advance(8_000);
  assert.deepEqual(
    h.requests.filter(request => request.path.endsWith(".woff2")).map(request => request.path),
    fontNames.map(name => "/fonts/subsets/" + name),
  );
  stop1();
  stop2();
});

test("does not download fonts when persistent progress storage is blocked", async () => {
  const h = harness();
  h.localStorage.getItem = () => { throw Error("Blocked"); };
  h.start();
  await h.advance(60_000);
  assert.deepEqual(h.requests.map(request => request.path), [manifestUrl]);
});
