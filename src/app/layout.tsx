import { homeFontBootstrap } from "@/lib/home-font-viewport";
import { deferredFontStyles } from "@/lib/font-styles.generated";
import { getSiteUrl } from "@/lib/site-config";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { site } from "@/lib/site";
import { deployedBuildCommit } from "@/lib/deploy-build";
import { getCachedSiteSettings } from "@/lib/server-data";
import { normalizeDarkMode, normalizeLayoutTheme, normalizePalette } from "@/lib/theme";
import "./globals.css";
import "aplayer/dist/APlayer.min.css";
import { siteSearchDescription } from "@/lib/seo";

// 让主样式里的导航和高频字先参与排版，其余字形表异步注册，按需下载分片。
const loadFontStyles = `(function(){
  var link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = ${JSON.stringify(deferredFontStyles)};
  link.fetchPriority = "low";
  document.head.appendChild(link);
})();`;

export async function generateMetadata(): Promise<Metadata> {
  const settings = getCachedSiteSettings();
  const siteName = settings.site_name?.trim() || site.name;
  const description = siteSearchDescription(settings);
  return {
    metadataBase: new URL(getSiteUrl(settings)),
    title: {
      default: siteName,
      template: `%s · ${siteName}`,
    },
    description,
    icons: {
      icon: "/pwa-icon/192",
      apple: "/pwa-icon/192",
    },
    openGraph: {
      type: "website",
      siteName,
      title: siteName,
      description,
      locale: "zh_CN",
    },
    robots: { index: true, follow: true },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  // iPhone 安装态需要此项才会暴露 safe-area-inset-*，供底部 PWA 导航避开 Home Indicator。
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light) and (max-width: 699px)", color: "#ffffff" },
    { media: "(prefers-color-scheme: light) and (min-width: 700px)", color: "#f7f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#1d1d22" },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const siteSettings = getCachedSiteSettings();
  const palette = normalizePalette(siteSettings.theme);
  const layoutTheme = normalizeLayoutTheme(siteSettings.layout_theme);
  const darkMode = normalizeDarkMode(siteSettings.dark_mode);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // 主题初始化：读 cookie（用户手动切换）> 后台设置的默认值 > 系统偏好。
  // 同时在首帧识别安装态 PWA，避免前台与后台在水合后才切换颜色。
  const themeInitScript = `(function(){try{var standalone=window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;document.documentElement.setAttribute("data-display-mode",standalone?"standalone":"browser");var m=${JSON.stringify(darkMode)};var c=document.cookie.match(/(?:^|; )theme_mode=([^;]+)/);var mode=c?decodeURIComponent(c[1]):m;var dark=mode==="dark"||(mode==="auto"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",dark?"dark":"light");}catch(e){}})();`;
  return (
    <html
      lang="zh-CN"
      data-scroll-behavior="smooth"
      data-palette={palette}
      data-layout-theme={layoutTheme}
      data-display-mode="browser"
      data-build-commit={deployedBuildCommit().slice(0, 7)}
      // data-theme 由内联脚本在 React 接管前设置（避免闪烁），
      // 用 suppressHydrationWarning 让 React 跳过对该元素的属性比对，防止水合报错 #418
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: loadFontStyles + homeFontBootstrap }} />
        <noscript>
          <link rel="stylesheet" href={deferredFontStyles} />
        </noscript>
      </head>
      <body className="min-h-full flex flex-col">
        {children}
      </body>
    </html>
  );
}
