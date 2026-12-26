import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-reading-"));
process.env.BLOG_ROOT = root;
process.env.BLOG_DB_PATH = path.join(root, "data", "blog.db");
const { db, upsertReferenceLibrarySnapshot, upsertArticleReferenceArchive } = await import("../src/lib/db.ts");
const { normalizeArticleReferenceSnapshot } = await import("../src/lib/article-reference.ts");
const { addAnnotation, updateAnnotation, relocateAnnotation, readingState, listExcerpts } = await import("../src/lib/admin/reading.ts");
test.after(() => { db.close(); fs.rmSync(root, { recursive:true,force:true }); });

test("annotation editing and relocation require the owning reference and current archive", () => {
  const snapshot=normalizeArticleReferenceSnapshot({url:"https://example.test/read",title:"研究文章"});
  const reference=upsertReferenceLibrarySnapshot(snapshot);
  const archive={canonical_url:snapshot.canonicalUrl,url:snapshot.url,title:"研究文章",source_name:"",author:"",published_at:"",
    reader_html:"",reader_markdown:"原文",reader_text:"原文",summary:"",key_points:"[]",ai_cleaned_at:"",
    raw_path:"",content_hash:"old",cache_report:"{}"};
  upsertArticleReferenceArchive(archive);
  const annotation=addAnnotation(reference.id,{contentHash:"old",start:0,quote:"原文",note:"初稿"});
  assert.ok(annotation);
  assert.equal(updateAnnotation(reference.id+1,annotation.id,"其他"),false);
  assert.equal(updateAnnotation(reference.id,annotation.id,"更新"),true);
  assert.equal(updateAnnotation(reference.id,annotation.id,"x".repeat(2001)),false);
  upsertArticleReferenceArchive({...archive,content_hash:"new"});
  assert.equal(relocateAnnotation(reference.id,annotation.id,"old",0,"原文"),false);
  assert.equal(relocateAnnotation(reference.id+1,annotation.id,"new",0,"原文"),false);
  assert.equal(relocateAnnotation(reference.id,annotation.id,"new",2,"新段落"),true);
  assert.deepEqual(readingState(reference.id,"new").annotations[0],{id:annotation.id,contentHash:"new",start:2,quote:"新段落",note:"更新"});
  assert.equal(listExcerpts("更新").items[0].id,annotation.id);
  assert.equal(listExcerpts("%").items.length,0);
  assert.equal(listExcerpts("研究").items.length,1);
  assert.equal(listExcerpts("不存在").items.length,0);
  for (let i = 0; i < 21; i++) {
    assert.ok(addAnnotation(reference.id,{contentHash:"new",start:i,quote:`第 ${i} 条`,note:"分页"}));
  }
  assert.equal(listExcerpts("分页",1).items.length,20);
  assert.equal(listExcerpts("分页",1).hasMore,true);
  assert.equal(listExcerpts("分页",2).items.length,1);
  assert.equal(listExcerpts("分页",2).hasMore,false);
});
