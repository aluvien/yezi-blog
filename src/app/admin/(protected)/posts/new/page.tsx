import { requireAdmin } from "@/lib/auth";
import { readNote } from "@/lib/knowledge/notes";
import { db } from "@/lib/db/core";
import { notFound } from "next/navigation";
import PostForm from "@/components/admin/PostForm";
import { articleReferenceRowToSnapshot, getReferenceLibraryItem, listAllTags, listCategories } from "@/lib/db";
import { listTopics } from "@/lib/db/topics";
import { listRevisions } from "@/lib/admin/editor-history";
import AdminPageHeader from "@/components/admin/AdminPageHeader";

export default async function NewPostPage({ searchParams }: {
  searchParams: Promise<{ note?:string; excerpt?:string; reference?: string | string[]; referenceId?: string | string[] }>;
}) {
  await requireAdmin();
  const query = await searchParams;
  const source = typeof query.referenceId === "string" && /^\d+$/.test(query.referenceId)
    ? getReferenceLibraryItem(Number(query.referenceId)) : undefined;
  if (query.referenceId !== undefined && !source) notFound();
  let knowledgeSeed: {origin:string;title:string;content:string}|undefined;
  if(query.note){
    const n=typeof query.note==="string" && readNote(query.note);
    if (!n || source) notFound();
    knowledgeSeed={origin:"note:"+n.uuid,title:n.title,content:n.markdown.replace(/!\[([^\]]*)\]\(\/api\/knowledge\/media\/[^)]+\)/g,"[待补图片 $1]").replace(/\[([^\]]+)\]\(\/(?:life\?view=mine|admin\/knowledge\?)[^)]*\)/g,"$1")};
  }
  if(query.excerpt){
    if(!source || !/^\d+$/.test(query.excerpt))notFound();
    const quote=db.prepare("SELECT quote FROM reference_annotations WHERE reference_id=? AND id=?").pluck().get(source.id,Number(query.excerpt)) as string|undefined;
    if(!quote)notFound();
    knowledgeSeed={origin:"excerpt:"+source.id+":"+query.excerpt,title:source.title,content:"> "+quote.replaceAll("\n","\n> ")+"\n\n"};
  }
  const initialReferences = source ? [articleReferenceRowToSnapshot({ ...source, post_id: 0 })] : [];
  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader backHref="/admin/posts" backLabel="返回文章列表" title="写文章" />
      {knowledgeSeed && <p className="admin-card p-3 text-sm">已从私人资料带入草稿，请核对公开范围与引用授权。私人图片需另行添加。</p>}
      <PostForm knowledgeSeed={knowledgeSeed} key={knowledgeSeed?.origin ?? source?.id ?? "new"} sourceReferenceId={source?.id} initialReferences={initialReferences}
        initialHistory={listRevisions({ origin:knowledgeSeed?.origin, referenceId: source?.id })} topics={listTopics()}
        categories={listCategories().map(c => c.name)} usedTags={listAllTags()} openReferenceDialog={query.reference === "1"} />
    </div>
  );
}
