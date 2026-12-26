import { homeFontAssets } from "@/lib/home-fonts";
import { PageFonts } from "@/components/site/PageFonts";
import type { Metadata } from "next";
import { getSiteAuthor, site } from "@/lib/site";
import { getAuthorAvatar } from "@/lib/author";
import { ClassicHome } from "@/components/site/ClassicHome";
import { getHomeCards } from "@/lib/home-feed";
import { getCachedSiteSettings } from "@/lib/server-data";
import { siteSearchDescription } from "@/lib/seo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return { description: siteSearchDescription(getCachedSiteSettings()), alternates: { canonical: "/" } };
}

export default function Home() {
  const siteSettings = getCachedSiteSettings();
  const authorName = getSiteAuthor(siteSettings);
  const authorAvatar = getAuthorAvatar(siteSettings) || undefined;

  const items = getHomeCards();
  const fonts = homeFontAssets(siteSettings, items);
  return (
    <>
      <PageFonts css={fonts.css} hrefs={fonts.hrefs.filter((href) => href.endsWith("/noto-serif-sc-400.woff2"))} />
      <ClassicHome
        items={items}
        siteName={siteSettings.site_name?.trim() || site.name}
        heroSrc={siteSettings.classic_home_image}
        homeIntro={siteSettings.classic_home_intro}
        homeMore={siteSettings.classic_home_more}
        homeSectionTitle={siteSettings.classic_home_section_title}
        includeBits={siteSettings.classic_home_include_bits !== "0"}
        authorName={authorName}
        authorAvatar={authorAvatar}
      />
    </>
  );
}
