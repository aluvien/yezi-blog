import { commonGlyphs, fontBundle } from "./home-fonts";

type PublicItem = { title: string; source?: string; recommendation?: string };
type PublicLifeText = {
  items: readonly PublicItem[];
  featured: readonly PublicItem[];
  topics: readonly { name: string }[];
};

/** Use only public text from the unfiltered first page. Never mix in search
 * terms, private drafts, or owner-specific controls in a public font URL. */
export function lifeFontGroups(settings: Record<string, string>, page: PublicLifeText) {
  const featured = page.featured.slice(0, 3);
  const items = page.items.slice(0, 12);
  const titles = items.map((item) => item.title.slice(0, 100)).join("");
  const recommendations = featured.map((item) => (item.recommendation || "").slice(0, 80)).join("");
  const topicNames = page.topics
    .slice(0, 12)
    .map((topic) => topic.name.slice(0, 32))
    .join("");
  const details = items.map((item) => (item.source || "").slice(0, 40) + (item.recommendation || "").slice(0, 80)).join("");
  const navigation = "跳到内容随笔絮语小记归档关于";
  const intro = "时间流经我们，如同风穿过回廊。为值得记下的片刻，留一份文字备份。";
  const controls = "不曾虚度的光精选搜索小记公开内容主题全部收藏引用笔记随笔絮语GitHub作品生活节点上一页下一页0123456789-·";
  return {
    "noto-serif-sc-600": commonGlyphs("小记无标题·↗" + titles, 192, true),
    "noto-serif-sc-400": commonGlyphs(
      navigation +
        featured.map((item) => item.title.slice(0, 100)).join("") +
        recommendations +
        "© " +
        (settings.site_name || "").slice(0, 80) +
        (settings.footer_text || "认真写字，也认真生活。").slice(0, 100),
      192,
      true,
    ),
    "lxgw-wenkai-lite": commonGlyphs(controls + intro + topicNames + details, 192, true),
  };
}

export function lifeFonts(settings: Record<string, string>, page: PublicLifeText) {
  return fontBundle("life", lifeFontGroups(settings, page));
}

/** Invoked only by an explicit prewarm, leaving idle workers free of feed data. */
export async function warmLifeFonts() {
  const { getSiteSettings } = await import("./db/settings");
  const { publicTopics } = await import("./db/topics");
  const { queryPublicLife } = await import("./knowledge/queries");
  const { items, featured } = queryPublicLife({ limit: 12 });
  return lifeFonts(getSiteSettings(), { items, featured, topics: publicTopics() });
}
