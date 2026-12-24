import { existsSync } from "node:fs";
import path from "node:path";
import { getProjectRoot } from "./uploads";

export const homeFontDirectory = () => path.join(getProjectRoot(), "data", "home-fonts");

// Next bundles instrumentation and route handlers separately. Share only the
// debounce callback, never site settings, post bodies or font buffers.
const state = globalThis as typeof globalThis & { refreshYeziHomeFonts?: () => void };

export function notifyHomeEdit() {
  state.refreshYeziHomeFonts?.();
}

export function startHomeFontRefresh() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  state.refreshYeziHomeFonts = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const { getSiteSettings } = await import("./db/settings");
        const { getHomeCards } = await import("./home-feed");
        const { homeFonts } = await import("./home-fonts");
        homeFonts(getSiteSettings(), getHomeCards());
      } catch (error) {
        console.warn("[fonts] 首页字体预生成失败，继续使用通用分片", error);
      }
    }, 350);
    timer.unref();
  };
  // Don't load the feed and Markdown renderer at idle on warm restarts.
  // The home request checks the exact content key, including after restores.
  if (!existsSync(homeFontDirectory())) notifyHomeEdit();
}
