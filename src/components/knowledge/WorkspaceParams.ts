import type { Topic } from "@/lib/db/topics";

export type Filters = { tab: string; kind: string; topic: number; tag: string; q: string; page: number };
export type Choice = Pick<Topic, "id" | "name" | "visibility" | "sort_order" | "count">;
export type FilterOptions = { topics: Choice[]; kinds: Record<string, string> };

export function workspaceUrl(filters: Filters, changes: Record<string, string | number | undefined> = {}) {
  const params = new URLSearchParams();
  const values = { ...filters, ...changes };
  for (const [key, value] of Object.entries(values)) {
    if (!value || (key === "page" && value === 1) || (key === "tab" && value === "inbox")) continue;
    params.set(key, String(value));
  }
  return params.size ? `/admin/knowledge?${params}` : "/admin/knowledge";
}
