import { getSiteUrl } from "@/lib/site-config";
import { getSiteSettings, listPosts, listMoments, parseMomentImages } from "@/lib/db";
import { stripMarkdown } from "@/lib/markdown";
import { site } from "@/lib/site";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function createRssResponse(feed: "site" | "posts" | "archives") {
  const settings = getSiteSettings();
  const siteUrl = getSiteUrl(settings);
  const classic = settings.layout_theme === "classic";
  const includeMoments = feed === "site";
  const channelTitle = { site: site.name, posts: site.name + " · 文章", archives: site.name + " · 归档" }[feed];
  const channelPath = { site: "", posts: PUBLIC_ROUTES.posts, archives: PUBLIC_ROUTES.archives }[feed];
  const channelDescription = {
    site: site.description,
    posts: "博客已发布的文章。",
    archives: "按时间浏览文章归档。",
  }[feed];
  const items = [
    ...listPosts().map((post) => ({
      title: post.title,
      link: `${siteUrl}${classic && feed === "site" ? "/essay" : "/posts"}/${post.slug}`,
      description: stripMarkdown(post.content, 200),
      pubDate: new Date(post.created_at).toUTCString(),
      guid: `post-${post.id}`,
    })),
    ...(includeMoments ? listMoments() : []).map((moment) => {
      const text = moment.content.replace(/\s+/g, " ").trim();
      const images = parseMomentImages(moment);
      return {
        title: text.length > 40 ? text.slice(0, 40) + "…" : text,
        link: `${siteUrl}${classic ? "/bits" : "/moments"}#moment-${moment.id}`,
        description: moment.content + (images.length ? `\n图片：${images.join(" ")}` : ""),
        pubDate: new Date(moment.created_at).toUTCString(),
        guid: `moment-${moment.id}`,
      };
    }),
  ].sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(channelTitle)}</title>
    <link>${escapeXml(siteUrl + channelPath)}</link>
    <description>${escapeXml(channelDescription)}</description>
    <language>zh-CN</language>
${items
  .map(
    (item) => `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <description>${escapeXml(item.description)}</description>
      <pubDate>${item.pubDate}</pubDate>
      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
    </item>`,
  )
  .join("\n")}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "no-store" },
  });
}
