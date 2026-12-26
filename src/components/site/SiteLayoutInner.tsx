"use client";

import { useEffect, type ComponentProps } from "react";
import { SiteNoticeProvider } from "./SiteNotice";
import { MusicInitializer } from "@/components/site/MusicInitializer";
import { CodeCopyInitializer } from "@/components/site/CodeCopyInitializer";
import { SiteArticleReferenceInitializer } from "@/components/site/SiteArticleReferenceInitializer";
import { GlobalMusicPlayer } from "@/components/site/GlobalMusicPlayer";
import { ErrorBoundary } from "@/components/site/ErrorBoundary";
import { ClassicShell } from "@/components/site/ClassicShell";

type Props = ComponentProps<typeof ClassicShell> & {
  player: ComponentProps<typeof GlobalMusicPlayer>;
};

// 站点设置在数据库边界统一为经典版。播放器常驻于页面内容之外，切换路由时不重建。
export function SiteLayoutInner({ player, ...shell }: Props) {
  // 未手动切换（无 theme_mode cookie）时跟随系统偏好变化。
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (!document.cookie.includes("theme_mode=")) {
        document.documentElement.setAttribute("data-theme", media.matches ? "dark" : "light");
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return (
    <SiteNoticeProvider>
      <ClassicShell {...shell} />
      <ErrorBoundary label="MusicInitializer">
        <MusicInitializer />
      </ErrorBoundary>
      <CodeCopyInitializer />
      <SiteArticleReferenceInitializer />
      <ErrorBoundary label="GlobalMusicPlayer">
        <GlobalMusicPlayer {...player} />
      </ErrorBoundary>
    </SiteNoticeProvider>
  );
}
