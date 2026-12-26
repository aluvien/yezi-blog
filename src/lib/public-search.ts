export const SEARCH_SCOPES = [
  { value: "all", label: "全部" },
  { value: "post", label: "随笔" },
  { value: "moment", label: "絮语" },
] as const;

export type SearchScope = (typeof SEARCH_SCOPES)[number]["value"];

export function searchScope(value: unknown): SearchScope {
  return value === "post" || value === "moment" ? value : "all";
}

export type SearchSuggestion = {
  id: number;
  title: string;
  date: string;
} & ({ type: "post"; slug: string } | { type: "moment" });
