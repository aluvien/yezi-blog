import type { TopicItem } from "@/lib/db/topics";

export type KnowledgeItem = TopicItem & {
  uuid: string;
  source: string;
  excerpt: string;
  tags: string[];
  starred: number;
  inbox: number;
  archived: number;
  progress: number;
  read: number;
};
export type KnowledgeResult = {
  items: KnowledgeItem[];
  featured: KnowledgeItem[];
  counts: Record<string, number>;
  total: number;
  hasMore: boolean;
};
export type NoteData = {
  id: number;
  uuid: string;
  title: string;
  markdown: string;
  doc: string;
  tags: string[];
  version: number;
  published: boolean;
  updatedAt: string;
};
export type NoteInput = Pick<NoteData, "title" | "markdown" | "doc" | "tags"> & { uuid?: string; version?: number };
export type NoteResult = { ok: true; note: NoteData } | { ok: false; error: string; conflict?: boolean };
