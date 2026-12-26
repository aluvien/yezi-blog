import type { ReferenceLibraryQuery } from "@/lib/db/references";

export type SearchParameters = Record<string, string | string[] | undefined>;

const periodDays = new Set(["7", "30", "365"]);

export function referenceFilters(params: SearchParameters, now = Date.now()) {
  const read = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const positive = (key: string) => {
    const value = Number(read(key));
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  };
  const status = read("status");
  const visibility = read("visibility");
  const period = read("period");
  const days = periodDays.has(period) ? Number(period) : 0;
  const query: ReferenceLibraryQuery = {
    keyword: read("q").slice(0, 120),
    fullText: true,
    status: ["inbox", "read", "archived"].includes(status) ? status : undefined,
    visibility: ["private", "public"].includes(visibility) ? visibility : undefined,
    favorite: read("favorite") === "1" || undefined,
    unorganized: read("unorganized") === "1" || undefined,
    archiveFailed: read("archiveFailed") === "1" || undefined,
    topicId: positive("topic"),
    source: read("source").slice(0, 100),
    category: read("category").slice(0, 80),
    tag: read("tag").slice(0, 80),
    savedSince: days ? new Date(now - days * 86400000).toISOString() : undefined,
    order: "saved",
  };
  const filters = new URLSearchParams();
  for (const [key, value] of Object.entries({
    q: query.keyword,
    status: query.status,
    visibility: query.visibility,
    favorite: query.favorite ? "1" : "",
    unorganized: query.unorganized ? "1" : "",
    archiveFailed: query.archiveFailed ? "1" : "",
    topic: query.topicId,
    source: query.source,
    category: query.category,
    tag: query.tag,
    period: days ? period : "",
  })) {
    if (value) filters.set(key, String(value));
  }
  return { query, filters, page: positive("page") ?? 1, id: positive("id") };
}

export function referenceHref(filters: URLSearchParams, updates: Record<string, string | number | undefined> = {}) {
  const next = new URLSearchParams(filters);
  for (const [key, value] of Object.entries(updates)) {
    if (value) next.set(key, String(value));
    else next.delete(key);
  }
  const query = next.toString();
  return query ? `/admin/references?${query}` : "/admin/references";
}
