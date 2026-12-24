import type { ContentMetrics, Moment, Post } from "@/lib/db";

export type PostSummary = Pick<Post, "id" | "title" | "slug" | "cover" | "category" | "tags" | "created_at"> & {
  excerpt: string;
};

export type FeedCard =
  | { type: "moment"; value: Moment }
  | { type: "post"; value: PostSummary };

export type FeedItem = FeedCard & { commentCount: number; metrics: ContentMetrics; initialLiked: boolean };

export function toPostSummary(post: Post, excerpt: string): PostSummary {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    cover: post.cover,
    category: post.category,
    tags: post.tags,
    created_at: post.created_at,
    excerpt,
  };
}
