import { SiteLayoutInner } from "@/components/site/SiteLayoutInner";
import { getCachedSiteSettings } from "@/lib/server-data";
import { renderMarkdown } from "@/lib/markdown";
import { DEFAULT_CLASSIC_SIDEBAR_INTRO } from "@/lib/theme";
import { getSiteUrl } from "@/lib/site-config";
import { siteStructuredData } from "@/lib/seo";
import { StructuredData } from "@/components/site/StructuredData";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  const siteSettings = getCachedSiteSettings();
  const classicSidebarIntro = Object.hasOwn(siteSettings, "classic_sidebar_intro")
    ? siteSettings.classic_sidebar_intro.trim()
    : DEFAULT_CLASSIC_SIDEBAR_INTRO;
  const classicSidebarIntroHtml = classicSidebarIntro ? renderMarkdown(classicSidebarIntro) : "";
  return (
    <>
      <StructuredData data={siteStructuredData(siteSettings, getSiteUrl(siteSettings))} />
      <SiteLayoutInner
        siteName={siteSettings.site_name?.trim() || "Whono"}
        footerText={siteSettings.footer_text?.trim() || "认真写字，也认真生活。"}
        sidebarIntroHtml={classicSidebarIntroHtml}
        player={{
          defaultMusic: siteSettings.default_music?.trim(),
          defaultMusicShuffle: siteSettings.default_music_shuffle === "1",
          musicFloatEnabled: siteSettings.music_float_enabled !== "0",
          musicFloatInfoEnabled: siteSettings.music_float_info_enabled !== "0",
          musicPosition: siteSettings.music_position,
          fallbackCover: siteSettings.site_logo?.trim(),
        }}
      >
        {children}
      </SiteLayoutInner>
    </>
  );
}
