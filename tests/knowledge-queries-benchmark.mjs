// Opt in with YEZI_QUERY_BENCH=1. The synthetic database is removed on completion.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { performance } from "node:perf_hooks";

test("10,000 entries, warmed SQLite search latency", { skip: process.env.YEZI_QUERY_BENCH !== "1" }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-search-benchmark-"));
  process.env.BLOG_ROOT = root;
  process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
  const { db } = await import("../src/lib/db/core.ts");
  const { queryKnowledge, queryPublicLife } = await import("../src/lib/knowledge/queries.ts");
  try {
    const reference = db.prepare(`INSERT INTO reference_library(url,canonical_url,title,note,created_at,updated_at)
      VALUES(?,?,?,?,?,?)`);
    const archive = db.prepare(`INSERT INTO article_reference_archives(url,canonical_url,reader_text,captured_at,updated_at)
      VALUES(?,?,?,?,?)`);
    const note =
      db.prepare(`INSERT INTO notes(title,markdown,created_at,updated_at,published_title,published_markdown,published_at)
      VALUES(?,?,?,?,?,?,?)`);
    const post = db.prepare(`INSERT INTO posts(title,slug,content,created_at,updated_at) VALUES(?,?,?,?,?)`);
    const text = "测试数据。基于个人知识库的开发流程和学习记录，包含满载数据检索和归档。".repeat(7);
    db.transaction(() => {
      for (let n = 0; n < 10000; n++) {
        const ts = new Date(1700000000000 + n * 1000).toISOString();
        const marker = n % 200 === 0 ? "少见词组" : "";
        const url = "https://example.invalid/" + n;
        if (n < 5000) {
          reference.run(url, url, "收藏" + n, "私人索引" + n, ts, ts);
          archive.run(url, url, text + marker, ts, ts);
        } else if (n < 8000) {
          note.run("笔记" + n, text + marker, ts, ts, "公开笔记" + n, text, n % 2 ? ts : null);
        } else {
          post.run("文章" + n, "post-" + n, text + marker, ts, ts);
        }
      }
    })();
    for (const [label, run, total] of [
      ["私人列表", () => queryKnowledge(), 10000],
      ["私人普通关键词", () => queryKnowledge({ q: "少见词组" }), 50],
      ["私人短词", () => queryKnowledge({ q: "少见" }), 50],
      ["私人宽泛关键词", () => queryKnowledge({ q: "个人知识库" }), 10000],
      ["公开小记", () => queryPublicLife(), 1500],
      ["公开关键词", () => queryPublicLife({ q: "个人知识库" }), 1500],
    ]) {
      const samples = [];
      for (let i = 0; i < 25; i++) {
        const start = performance.now();
        const result = run();
        const elapsed = performance.now() - start;
        assert.equal(result.total, total, label);
        if (i >= 5) samples.push(elapsed);
      }
      samples.sort((a, b) => a - b);
      console.log(label, "P50", samples[9].toFixed(2), "ms", "P95", samples[18].toFixed(2), "ms");
    }
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
