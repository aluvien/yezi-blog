import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

delete process.env.LLM_API_KEY;
delete process.env.OPENAI_API_KEY;
const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-reference-inbox-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");

const { normalizeArticleReferenceSnapshot } = await import("../src/lib/article-reference.ts");
const { db, getReferenceLibraryItem, listReferenceLibrary } = await import("../src/lib/db.ts");
const { collectReference, retryReferenceParse } = await import("../src/lib/admin/reference-inbox.ts");
const { editReference, bulkEditReferences } = await import("../src/lib/admin/reference-management.ts");
const { referenceFilters, referenceHref } = await import("../src/lib/admin/reference-filters.ts");
const { getArticleReferenceArchiveJob, runArticleReferenceArchiveJob } = await import(
  "../src/lib/article-reference-archive-jobs.ts"
);
const { saveTopic, topicIdsFor } = await import("../src/lib/db/topics.ts");

test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("收藏先落库，重复链接复用记录，解析失败可以重试且保留已编辑资料", async () => {
  const url = "https://example.com/article?id=123";
  const saved = collectReference(url + "&utm_source=share#section");
  assert.equal(getArticleReferenceArchiveJob(saved.jobId).url, url);
  assert.equal(getArticleReferenceArchiveJob(saved.jobId).state, "queued");
  const placeholder = getReferenceLibraryItem(saved.id);
  assert.equal(placeholder.parse_status, "pending");
  assert.equal(placeholder.visibility, "private");
  assert.deepEqual(collectReference(url), { id: saved.id, existing: true, jobId: null, error: "" });
  const topic = saveTopic("架构", "private", 0);
  assert.equal(
    editReference(saved.id, {
      note: "私人备注",
      recommendation: "推荐阅读",
      category: "技术",
      tags: "博客",
      topicIds: [topic],
    }).ok,
    true,
  );
  await runArticleReferenceArchiveJob(saved.jobId, async () => {
    throw new Error("暂时无法连接");
  });
  assert.equal(getArticleReferenceArchiveJob(saved.jobId).state, "failed");
  assert.equal(getReferenceLibraryItem(saved.id).parse_status, "failed");
  assert.equal(getReferenceLibraryItem(saved.id).parse_error, "暂时无法连接");
  assert.deepEqual(collectReference(url), { id: saved.id, existing: true, jobId: null, error: "" });

  const request = retryReferenceParse(saved.id);
  const canonical = "https://example.com/a/123";
  let requests = 0;
  const fetchPage = async () => {
    requests++;
    const text = "这是一段可以在后台阅读的网页正文。".repeat(30);
    return {
      snapshot: normalizeArticleReferenceSnapshot({ title: "标题", source: "网站", url, canonicalUrl: canonical }),
      text,
      html: `<article><h1>标题</h1><p>${text}</p></article>`,
      finalUrl: canonical,
    };
  };
  await Promise.all([
    runArticleReferenceArchiveJob(request.jobId, fetchPage),
    runArticleReferenceArchiveJob(request.jobId, fetchPage),
  ]);
  assert.equal(getArticleReferenceArchiveJob(request.jobId).state, "completed");
  assert.equal(getArticleReferenceArchiveJob(request.jobId).result.summaryGenerated, false);
  assert.equal(requests, 1);
  const updated = getReferenceLibraryItem(saved.id);
  assert.equal(updated.title, "标题");
  assert.ok(updated.archive_captured_at);
  assert.equal(updated.parse_status, "ready");
  assert.equal(updated.note, "私人备注");
  assert.equal(updated.recommendation, "推荐阅读");
  assert.equal(updated.category, "技术");
  assert.equal(updated.tags, '["博客"]');
  assert.deepEqual(topicIdsFor("reference", saved.id), [topic]);
  assert.deepEqual(collectReference(canonical), { id: saved.id, existing: true, jobId: null, error: "" });
  assert.deepEqual(collectReference(url), { id: saved.id, existing: true, jobId: null, error: "" });
});

test("拒绝不安全链接，解析完成时已移除的记录不会重新出现", async () => {
  for (const url of ["file:///etc/hosts", "https://127.0.0.1/", "https://user:pass@example.com", "http://[::1]/"]) {
    assert.throws(() => collectReference(url));
  }
  const { id, jobId } = collectReference("https://example.com/deleted");
  await runArticleReferenceArchiveJob(jobId, async (url) => {
    db.prepare("DELETE FROM reference_library WHERE id=?").run(id);
    return { snapshot: { url, canonicalUrl: url, title: "已删除" } };
  });
  assert.equal(getReferenceLibraryItem(id), undefined);
});

test("达到并发上限仍保存链接，释放任务后可以重试", () => {
  const entries = ["one", "two", "three", "four"].map((name) => collectReference("https://example.com/" + name));
  assert.ok(entries.slice(0, 3).every((item) => item.jobId));
  assert.equal(entries[3].jobId, null);
  assert.equal(getReferenceLibraryItem(entries[3].id).parse_status, "failed");
  assert.match(entries[3].error, /多个正文缓存任务/);
  db.prepare("DELETE FROM article_reference_archive_jobs WHERE state = 'queued'").run();
  assert.ok(retryReferenceParse(entries[3].id).jobId);
  assert.equal(getReferenceLibraryItem(entries[3].id).parse_status, "pending");
  db.prepare("DELETE FROM article_reference_archive_jobs WHERE state = 'queued'").run();
});

test("失效的运行中任务可重新排队，同步提交不重复创建任务", async () => {
  const { id, jobId } = collectReference("https://example.com/stale");
  db.prepare("UPDATE article_reference_archive_jobs SET state = 'running', updated_at = ? WHERE id = ?").run(
    new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    jobId,
  );
  assert.equal(retryReferenceParse(id).jobId, jobId);
  assert.equal(getArticleReferenceArchiveJob(jobId).state, "queued");
  assert.equal(retryReferenceParse(id).jobId, jobId);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM article_reference_archive_jobs WHERE url=?").get("https://example.com/stale").n,
    1,
  );
  db.prepare("DELETE FROM article_reference_archive_jobs WHERE id = ?").run(jobId);
});

test("批量编辑验证全部目标，追加主题并保留备注、推荐语、标签", () => {
  const ids = ["first", "second"].map((slug) => collectReference("https://example.com/" + slug).id);
  const [first, second] = ids;
  const old = saveTopic("已有主题", "private", 0);
  const next = saveTopic("新增主题", "private", 0);
  editReference(first, { topicIds: [old], note: "仅我可见", recommendation: "公开推荐", tags: "数据库" });
  assert.equal(bulkEditReferences([...ids, 99999], { kind: "archive" }).ok, false);
  assert.equal(getReferenceLibraryItem(first).status, "inbox");
  for (const edit of [
    { kind: "topic", topicId: next },
    { kind: "category", category: "研发" },
    { kind: "visibility", visibility: "public" },
    { kind: "archive" },
  ])
    assert.equal(bulkEditReferences(ids, edit).ok, true);
  assert.deepEqual(topicIdsFor("reference", first).sort(), [old, next].sort());
  assert.deepEqual(topicIdsFor("reference", second), [next]);
  const updated = getReferenceLibraryItem(first);
  assert.equal(updated.visibility, "public");
  assert.equal(updated.status, "archived");
  assert.equal(updated.category, "研发");
  assert.equal(updated.note, "仅我可见");
  assert.equal(updated.recommendation, "公开推荐");
  assert.equal(updated.tags, '["数据库"]');
  const query = referenceFilters({ q: "仅我可见", visibility: "public", status: "archived", topic: String(next) }).query;
  assert.deepEqual(
    listReferenceLibrary(query).map((item) => item.id),
    [first],
  );
});

test("筛选与分页只保留有效条件，保留搜索词和所选主题", () => {
  const now = Date.parse("2026-12-25T12:00:00.000Z");
  const { query, filters, page } = referenceFilters(
    {
      q: "  公众号 & X  ",
      page: "-1",
      period: "7",
      topic: "3",
      favorite: "1",
      source: "公众号",
      status: "draft",
      id: "12",
      visibility: "unknown",
    },
    now,
  );
  assert.equal(page, 1);
  assert.equal(query.savedSince, "2026-12-18T12:00:00.000Z");
  const url = new URL(referenceHref(filters, { page: 2 }), "https://example.com");
  assert.equal(url.searchParams.get("q"), "公众号 & X");
  assert.equal(url.searchParams.get("topic"), "3");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(url.searchParams.get("favorite"), "1");
  assert.equal(url.searchParams.has("id"), false);
  assert.equal(url.searchParams.has("visibility"), false);
  assert.equal(url.searchParams.has("status"), false);
  assert.equal(referenceFilters({ period: "__proto__" }).query.savedSince, undefined);
});
