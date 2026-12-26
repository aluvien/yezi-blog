import PublicLifeView, { type PublicLifeItem } from "./PublicLifeView";
import { publicTopics } from "@/lib/db/topics";
import { lifeFonts } from "@/lib/life-fonts";
import { getCachedSiteSettings } from "@/lib/server-data";
import { queryPublicLife } from "@/lib/knowledge/queries";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";
import type { KnowledgeItem } from "@/lib/knowledge/types";
import {
  getLifeEventsByIds,
  getWorksByIds,
  getGithubRepositoriesByIds,
  getReferencesByIds,
  type LifeFeedItem,
} from "@/lib/db";
import { ClassicLifeDetailList } from "./ClassicLifePage";
import { ClassicReferenceList } from "./ClassicReferenceList";

const types: Record<string, string> = {
  references: "reference",
  notes: "note",
  posts: "post",
  moments: "moment",
  github: "github_repository",
  works: "work",
  milestones: "life_event",
};
function first(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value || "").trim();
}
function present(item: KnowledgeItem): PublicLifeItem {
  let url = item.url;
  if (item.type === "post") url = PUBLIC_ROUTES.post(item.url);
  if (item.type === "moment") url = PUBLIC_ROUTES.moment(item.id);
  if (item.type === "life_event")
    url = `/life?type=milestones&page=${encodeURIComponent(item.url)}#life-life-event-${item.id}`;
  return {
    type: item.type,
    id: item.id,
    title: item.title,
    time: item.time,
    url,
    recommendation: item.recommendation,
    source: item.source,
  };
}
export default function PublicLife({
  params,
  owner,
}: {
  params: Record<string, string | string[] | undefined>;
  owner: boolean;
}) {
  const topic = first(params.topic).slice(0, 120);
  const query = first(params.q).slice(0, 120);
  const requestedType = first(params.type);
  const type = Object.hasOwn(types, requestedType) ? requestedType : "all";
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(first(params.page))) || 1));
  const limit = 12;
  const { items, featured, counts, total } = queryPublicLife({ type: types[type], q: query, topic, page, limit });
  const countsByTab: Record<string, number> = { all: Object.values(counts).reduce((sum, count) => sum + count, 0) };
  for (const [tab, dataType] of Object.entries(types)) countsByTab[tab] = counts[dataType] || 0;
  // Reuse the existing detailed views so life-event text, images, dates and
  // reference descriptions remain available after selecting a category.
  let details: React.ReactNode;
  const ids = items.map((item) => item.id);
  if (type === "references") {
    const records = getReferencesByIds(ids);
    details = <ClassicReferenceList references={ids.flatMap((id) => (records.get(id) ? [records.get(id)!] : []))} />;
  } else if (type === "milestones" || type === "works" || type === "github") {
    const records =
      type === "milestones"
        ? getLifeEventsByIds(ids)
        : type === "works"
          ? getWorksByIds(ids)
          : getGithubRepositoriesByIds(ids);
    const feed: LifeFeedItem[] = [];
    for (const item of items) {
      const value = records.get(item.id);
      if (!value) continue;
      if (type === "milestones")
        feed.push({
          type: "life_event",
          id: item.id,
          sort_time: item.time,
          value: value as ReturnType<typeof getLifeEventsByIds> extends Map<number, infer T> ? T : never,
        });
      if (type === "works")
        feed.push({
          type: "work",
          id: item.id,
          sort_time: item.time,
          value: value as ReturnType<typeof getWorksByIds> extends Map<number, infer T> ? T : never,
        });
      if (type === "github")
        feed.push({
          type: "github_repository",
          id: item.id,
          sort_time: item.time,
          value: value as ReturnType<typeof getGithubRepositoriesByIds> extends Map<number, infer T> ? T : never,
        });
    }
    details = <ClassicLifeDetailList items={feed} />;
  }
  const content = { topics: publicTopics(), featured: featured.map(present), items: items.map(present) };
  const fonts = !topic && !query && type === "all" && page === 1 ? lifeFonts(getCachedSiteSettings(), content) : null;
  // Only the timeline title should compete with the render-blocking CSS.
  // Match the face by name since a new subset may still be generating.
  const titleFont = fonts?.hrefs.find((href) => href.endsWith("/noto-serif-sc-600.woff2"));
  return (
    <>
      {titleFont && <link rel="preload" as="font" href={titleFont} type="font/woff2" crossOrigin="anonymous" />}
      {fonts?.css && <style>{fonts.css}</style>}
      <PublicLifeView
        {...content}
        owner={owner}
        topic={topic}
        query={query}
        type={type}
        page={page}
        limit={limit}
        total={total}
        counts={countsByTab}
        details={details}
      />
    </>
  );
}
