import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as nodeModule from "node:module";

// This file owns an isolated database. No production data or network is used.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-reference-jobs-lazy-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
let archiveImports = 0;
const heavyImports = [];
const hooks = nodeModule.registerHooks?.({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/article-reference-archive") archiveImports++;
    if (["marked", "linkedom", "@mozilla/readability", "sanitize-html"].includes(specifier)) heavyImports.push(specifier);
    return nextResolve(specifier, context);
  },
});
const jobs = await import("../src/lib/article-reference-archive-jobs.ts");
const { db } = await import("../src/lib/db/core.ts");
const records = await import("../src/lib/db/references.ts");
const { normalizeReferenceUrl } = await import("../src/lib/article-reference-normalize-url.ts");

test.after(() => {
  hooks?.deregister();
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("an empty startup and synchronous job creation do not import the archive parser", {
  skip: !hooks && "Node 22.15 or newer provides module load observation",
}, () => {
  jobs.resumeArticleReferenceArchiveJobs();
  assert.equal(archiveImports, 0);
  assert.deepEqual(heavyImports, []);
  const first = jobs.createArticleReferenceArchiveJob("https://x.com/test/status/123456789?s=1#fragment");
  assert.equal(first.job.url, "https://x.com/test/status/123456789");
  assert.equal(first.job.state, "queued");
  assert.equal(first.reused, false);
  const second = jobs.createArticleReferenceArchiveJob("https://twitter.com/test/status/123456789");
  assert.equal(second.job.id, first.job.id);
  assert.equal(second.reused, true);
  assert.equal(archiveImports, 0);
  assert.deepEqual(heavyImports, []);
  db.prepare("DELETE FROM article_reference_archive_jobs").run();
});

test("lightweight URL checks preserve public normalization and reject disallowed inputs", async () => {
  const server = await import("../src/lib/article-reference-server.ts");
  assert.equal(server.normalizeReferenceUrl, normalizeReferenceUrl);
  const valid = [
    [" https://example.com/a?x=1#section ", "https://example.com/a?x=1"],
    ["https://twitter.com/example/status/123456789?s=1", "https://x.com/example/status/123456789"],
    ["https://x.com/i/web/status/123456789", "https://x.com/i/web/status/123456789"],
    ["http://example.com:80/", "http://example.com/"],
  ];
  for (const [input, expected] of valid) {
    assert.equal(normalizeReferenceUrl(input), expected);
    assert.equal(server.normalizeReferenceUrl(input), expected);
  }
  for (const input of [
    "", "no-protocol", "file:///etc/passwd", "ftp://example.com/",
    "http://user:password@example.com/", "http://localhost/", "http://test.localhost/",
    "http://example.local/", "http://metadata.google/", "http://metadata.google.internal/",
    "http://instance-data.ec2.internal/", "http://127.0.0.1/", "http://[::1]/",
    "http://169.254.169.254/", "http://10.2.3.4/", "https://example.com/" + "x".repeat(2_001),
  ]) {
    assert.throws(() => normalizeReferenceUrl(input), undefined, input);
    assert.throws(() => jobs.createArticleReferenceArchiveJob(input), undefined, input);
  }
  assert.equal(archiveImports, 0);
});

test("job limit and reused URLs retain their existing behavior", () => {
  for (let index = 0; index < 3; index++) {
    assert.equal(jobs.createArticleReferenceArchiveJob(`https://example.com/post-${index}`).reused, false);
  }
  assert.equal(jobs.createArticleReferenceArchiveJob("https://example.com/post-1").reused, true);
  assert.throws(() => jobs.createArticleReferenceArchiveJob("https://example.com/overflow"), /多个正文缓存任务/);
  assert.equal(archiveImports, 0);
  db.prepare("DELETE FROM article_reference_archive_jobs").run();
});

test("a claimed job loads the parser lazily and records errors without accessing the network", async () => {
  const id = "test-invalid-scheme";
  records.createArticleReferenceArchiveJobRecord(id, "file:///not-a-network-url");
  const oldError = console.error;
  console.error = () => {};
  try {
    await jobs.runArticleReferenceArchiveJob(id);
    const job = jobs.getArticleReferenceArchiveJob(id);
    assert.equal(job?.state, "failed");
    assert.match(job?.error ?? "", /只支持 http 或 https/);
    if (hooks) assert.equal(archiveImports, 1);
    await jobs.runArticleReferenceArchiveJob(id);
    if (hooks) assert.equal(archiveImports, 1, "a failed claim must not reload or rerun the task");
  } finally {
    console.error = oldError;
    db.prepare("DELETE FROM article_reference_archive_jobs").run();
  }
});

test("startup requeues and executes a stale claimed job", async () => {
  const id = "test-stale-scheme";
  records.createArticleReferenceArchiveJobRecord(id, "file:///not-a-network-url");
  db.prepare("UPDATE article_reference_archive_jobs SET state = 'running', updated_at = ? WHERE id = ?")
    .run(new Date(Date.now() - 20 * 60 * 1_000).toISOString(), id);
  const oldError = console.error;
  console.error = () => {};
  try {
    jobs.resumeArticleReferenceArchiveJobs();
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline && jobs.getArticleReferenceArchiveJob(id)?.state !== "failed") {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(jobs.getArticleReferenceArchiveJob(id)?.state, "failed");
    assert.match(jobs.getArticleReferenceArchiveJob(id)?.error ?? "", /只支持 http 或 https/);
  } finally {
    console.error = oldError;
    db.prepare("DELETE FROM article_reference_archive_jobs").run();
  }
});
