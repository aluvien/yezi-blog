import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-editor-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db, createPost, getPost, upsertReferenceLibrarySnapshot, upsertArticleReferenceArchive } = await import(
  "../src/lib/db.ts"
);
const { createPostEntry, updatePostEntry, attachArticleReferenceToPost } = await import("../src/lib/admin/posts.ts");
const { saveEditorDraft, readRevision, listRevisions, listNewDrafts, postDraft } = await import(
  "../src/lib/admin/editor-history.ts"
);
const { incomingPostLinks, outgoingPostLinks } = await import("../src/lib/admin/editor-references.ts");
const { readingState, addAnnotation, removeAnnotation, saveReadingProgress } = await import("../src/lib/admin/reading.ts");
const { normalizeArticleReferenceSnapshot, encodeArticleReferenceMarker, encodeSiteArticleReferenceMarker } = await import(
  "../src/lib/article-reference.ts"
);

test.after(() => {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("private autosaves are revision-checked and bounded, including for published posts", () => {
  const post = createPost({ title: "线上正文", content: "已发布", status: "published" });
  const scope = { postId: post.id };
  const original = postDraft(post);
  let id = 0;
  for (let i = 0; i < 25; i++) {
    const result = saveEditorDraft(scope, { ...original, content: String(i) }, id);
    assert.equal(result.ok, true);
    id = result.revisions[0].id;
    db.prepare("UPDATE editor_revisions SET saved_at = ? WHERE id = ?").run(
      new Date(Date.now() - (25 - i) * 90_000).toISOString(),
      id,
    );
  }
  assert.equal(getPost(post.id).content, "已发布");
  assert.equal(listRevisions(scope).length, 20);
  assert.equal(readRevision(scope, id).content, "24");
  assert.equal(readRevision({ referenceId: post.id }, id), null);
  assert.equal(saveEditorDraft(scope, original, 0).conflict, true);
  assert.equal(readRevision(scope, id).content, "24");
});

test("only explicit publication exposes a new private citation and draft history follows its post", async () => {
  const snapshot = normalizeArticleReferenceSnapshot({ url: "https://example.test/private", title: "私密资料" });
  const source = upsertReferenceLibrarySnapshot(snapshot);
  const input = {
    title: "从收藏写作",
    slug: "from-source",
    category: "",
    tags: "",
    cover: null,
    attachmentIds: [],
    status: "published",
    content: encodeArticleReferenceMarker(snapshot),
    referenceSnapshots: [snapshot],
  };
  const scope = { referenceId: source.id };
  const draft = { ...input, attachments: [], status: "draft" };
  assert.equal(saveEditorDraft(scope, draft, 0).ok, true);
  assert.equal(listNewDrafts()[0].referenceId, source.id);
  const refused = await createPostEntry(input, scope);
  assert.deepEqual(refused.privateReferences, [snapshot.title]);
  assert.equal(listRevisions(scope).length, 1);
  const created = await createPostEntry({ ...input, status: "draft" }, scope);
  const id = created.data.id;
  assert.equal(listRevisions(scope).length, 0);
  assert.equal(listNewDrafts().length, 0);
  assert.equal(listRevisions({ postId: id }).length, 2);
  assert.equal((await updatePostEntry(id, input)).ok, false);
  assert.equal(getPost(id).status, "draft");
  assert.equal((await updatePostEntry(id, { ...input, confirmPrivateReferences: true })).ok, true);
  assert.equal((await updatePostEntry(id, input)).ok, true);
  const other = createPost({ title: "已有文章", content: "正文", status: "published" });
  assert.equal((await attachArticleReferenceToPost(other.id, snapshot)).ok, false);
  assert.equal(getPost(other.id).content, "正文");
});

test("incoming and outgoing links recognize internal markers and Markdown URLs", () => {
  const first = createPost({ title: "文章甲", slug: "first-article", content: "正文" });
  const second = createPost({ title: "文章乙", content: encodeSiteArticleReferenceMarker(first) });
  const incoming = incomingPostLinks(first);
  const outgoing = outgoingPostLinks(first.id, `[文章乙](/posts/${second.slug}#section)`);
  assert.ok(incoming.some((post) => post.id === second.id));
  assert.ok(outgoing.some((post) => post.id === second.id));
});

test("reading positions and highlights stay tied to the correct archive and reference", () => {
  const snapshot = normalizeArticleReferenceSnapshot({ url: "https://example.test/read", title: "阅读" });
  const source = upsertReferenceLibrarySnapshot(snapshot);
  const archive = {
    canonical_url: snapshot.canonicalUrl,
    url: snapshot.url,
    title: "阅读",
    source_name: "",
    author: "",
    published_at: "",
    reader_html: "",
    reader_markdown: "正文",
    reader_text: "正文",
    summary: "",
    key_points: "[]",
    ai_cleaned_at: "",
    raw_path: "",
    content_hash: "first",
    cache_report: "{}",
  };
  upsertArticleReferenceArchive(archive);
  assert.equal(saveReadingProgress(source.id, "first", 0.6), true);
  assert.equal(saveReadingProgress(source.id, "first", 1.5), false);
  const annotation = addAnnotation(source.id, { contentHash: "first", start: 0, quote: "正文", note: "划线" });
  assert.equal(readingState(source.id, "first").position.progress, 0.6);
  assert.equal(readingState(source.id, "first").annotations[0].note, "划线");
  upsertArticleReferenceArchive({ ...archive, content_hash: "new" });
  assert.equal(saveReadingProgress(source.id, "first", 0.9), false);
  assert.equal(readingState(source.id, "new").position, undefined);
  assert.equal(readingState(source.id, "new").annotations[0].contentHash, "first");
  assert.equal(removeAnnotation(source.id + 1, annotation.id), false);
  assert.equal(removeAnnotation(source.id, annotation.id), true);
});
