import { notFound } from "next/navigation";
import PostForm from "@/components/admin/PostForm";
import { articleReferenceRowToSnapshot, getReferenceLibraryItem, listAllTags, listCategories } from "@/lib/db";
import { listTopics } from "@/lib/db/topics";
import { listRevisions } from "@/lib/admin/editor-history";
import AdminPageHeader from "@/components/admin/AdminPageHeader";

export default async function NewPostPage({ searchParams }: {
  searchParams: Promise<{ reference?: string | string[]; referenceId?: string | string[] }>;
}) {
  const query = await searchParams;
  const source = typeof query.referenceId === "string" && /^\d+$/.test(query.referenceId)
    ? getReferenceLibraryItem(Number(query.referenceId)) : undefined;
  if (query.referenceId !== undefined && !source) notFound();
  const initialReferences = source ? [articleReferenceRowToSnapshot({ ...source, post_id: 0 })] : [];
  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader backHref="/admin/posts" backLabel="返回文章列表" title="写文章" />
      <PostForm key={source?.id ?? "new"} sourceReferenceId={source?.id} initialReferences={initialReferences}
        initialHistory={listRevisions({ referenceId: source?.id })} topics={listTopics()}
        categories={listCategories().map(c => c.name)} usedTags={listAllTags()} openReferenceDialog={query.reference === "1"} />
    </div>
  );
}
