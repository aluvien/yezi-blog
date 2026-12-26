import { notFound } from "next/navigation";
import { getPost, getPostAttachments, listAllTags, listArticleReferenceSnapshotsForPost, listCategories } from "@/lib/db";
import { incomingPostLinks } from "@/lib/admin/editor-references";
import { listRevisions } from "@/lib/admin/editor-history";
import { listTopics } from "@/lib/db/topics";
import PostForm from "@/components/admin/PostForm";
import AdminPageHeader from "@/components/admin/AdminPageHeader";

export const dynamic = "force-dynamic";

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = getPost(Number(id));
  if (!post) notFound();
  const categories = listCategories().map((c) => c.name);
  const usedTags = listAllTags();
  return (
    <div className="admin-page flex flex-col gap-4">
      <AdminPageHeader backHref="/admin/posts" backLabel="返回文章列表" title="编辑文章" />
      <PostForm post={post} initialAttachments={getPostAttachments(post.id)} initialReferences={listArticleReferenceSnapshotsForPost(post.id)} incoming={incomingPostLinks(post)} initialHistory={listRevisions({ postId: post.id })} topics={listTopics()} categories={categories} usedTags={usedTags} />
    </div>
  );
}
