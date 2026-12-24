import { cache } from "react";
import {
  getPostBySlug,
  getSiteSettings,
  listPublishedTags,
} from "@/lib/db";

/** Request-local memoization for identical server-component reads. */
export const getCachedSiteSettings = cache(() => getSiteSettings());
export const getCachedPublishedTags = cache((limit: number) => listPublishedTags(limit));
export const getCachedPostBySlug = cache((slug: string) => getPostBySlug(slug));
