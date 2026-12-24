import { getCommentAvatar } from "@/lib/author";
import { listApprovedComments } from "@/lib/db";

/** Explicit public fields only. Email is used server-side for the optional avatar. */
export function publicComments(type: "post" | "moment", id: number, settings: Record<string, string>) {
  return listApprovedComments(type, id).map(comment => ({
    id: comment.id,
    nickname: comment.nickname,
    avatar: getCommentAvatar(comment, settings),
    content: comment.content,
    created_at: comment.created_at,
    admin_reply: comment.admin_reply,
    replied_at: comment.replied_at,
  }));
}
