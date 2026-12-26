import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, statSync, utimesSync } from "node:fs";
import path from "node:path";
import { fontSourceVersions, homeFontCharacters } from "./font-styles.generated";
import type { FeedCard } from "./mobile-feed";
import { stripMarkdown } from "./markdown";
import { homeFontDirectory } from "./home-font-refresh";

// A compact lookup avoids scanning the entire CJK repertoire for each character.
const common = new Uint8Array(0xa000 - 0x4e00);
for (const ch of homeFontCharacters) common[ch.charCodeAt(0) - 0x4e00] = 1;

// These glyphs have matching metrics and contours in the bundled TrueType
// sources and the site's Latin font files. Keep other punctuation on its
// original stylesheet, including the full-width tilde and en dash.
const matchingPunctuation = "©·，。！：；？《》、…“”‘’（）「」—【】〈〉↗";

export function commonGlyphs(text: string, limit: number, includeLatin = false) {
  const characters = new Set<string>();
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (common[code - 0x4e00] || (includeLatin && ((code >= 32 && code <= 126) || matchingPunctuation.includes(ch)))) {
      characters.add(ch);
    }
    if (characters.size === limit) break;
  }
  return [...characters].sort().join("");
}

// Bound both generated size and work per request. Characters outside the budget
// keep using the original lazy subsets, including all extension ideographs.
export function homeFontGroups(settings: Record<string, string>, items: FeedCard[]) {
  const intro = [settings.classic_home_intro, settings.classic_home_more, settings.classic_home_section_title]
    .map(value => stripMarkdown((value || "").slice(0, 1200), 400)).join("");
  const name = (settings.site_name || "").slice(0, 80);
  const author = (settings.author_name || "").slice(0, 80);
  let copy = "发布于";
  let titles = author;
  for (const item of items) {
    if (item.type === "post") {
      titles += item.value.title.slice(0, 140);
      copy += (item.value.category || "").slice(0, 80) + item.value.excerpt;
    } else if (settings.classic_home_include_bits !== "0") {
      copy += stripMarkdown(item.value.content.slice(0, 1200), 360);
    }
  }
  return {
    "lxgw-wenkai-lite": commonGlyphs(copy, 192),
    "noto-serif-sc-400": commonGlyphs("跳到内容随笔絮语小记归档关于发布于" + name + intro + author + (settings.footer_text || "认真写字，也认真生活。").slice(0, 100), 128),
    "noto-serif-sc-600": commonGlyphs(titles, 96),
  };
}

type Profile = "home" | "life";
type FontFacePlan = { face: string; text: string; key: string };
type FontJob = { profile: Profile; signature: string; missing: FontFacePlan[]; protected: string[] };
const queue = globalThis as typeof globalThis & {
  yeziFontJob?: string;
  yeziFontPending?: Map<Profile, FontJob>;
  yeziFontRetry?: Partial<Record<Profile, number>>;
};

function facePlans(profile: Profile, groups: ReturnType<typeof homeFontGroups>): FontFacePlan[] {
  const version = profile === "home" ? "v4" : "life-v1";
  return Object.entries(groups).filter(([, text]) => text).map(([face, text]) => ({
    face,
    text,
    key: createHash("sha256").update(version + ":" + fontSourceVersions[face as keyof typeof fontSourceVersions] + ":" + face + ":" + text).digest("hex").slice(0, 24),
  }));
}

function generate(job: FontJob) {
  const { profile, signature, missing } = job;
  if (process.env.BLOG_BUILD_READONLY === "true" || Date.now() < (queue.yeziFontRetry?.[profile] ?? 0)) return;
  // A single worker handles both pages. Keep only the latest glyphs per page
  // while it runs, never the source cards, settings or font buffers.
  if (queue.yeziFontJob) {
    if (signature === queue.yeziFontJob) queue.yeziFontPending?.delete(profile);
    else (queue.yeziFontPending ??= new Map()).set(profile, job);
    return;
  }
  queue.yeziFontJob = signature;
  // This short job finishes before tiered WASM compilation pays for itself.
  const worker = execFile(process.execPath, [
    "--liftoff-only", "--max-old-space-size=48", "--max-semi-space-size=2", path.join(process.cwd(), "runtime/home-fonts.mjs"),
    homeFontDirectory(),
  ], { timeout: 30_000, env: { NODE_ENV: "production" } }, (error) => {
    delete queue.yeziFontJob;
    if (error) {
      (queue.yeziFontRetry ??= {})[profile] = Date.now() + 60_000;
      console.warn("[fonts] " + (profile === "home" ? "首页" : "小记") + "字体生成失败，继续使用通用分片", error.message);
    }
    const pending = queue.yeziFontPending;
    if (pending) {
      const next = pending.values().next().value as FontJob | undefined;
      if (next) pending.delete(next.profile);
      if (!pending.size) delete queue.yeziFontPending;
      if (next) generate(next);
    }
  });
  worker.stdin?.on("error", () => { /* execFile reports worker failure. */ });
  worker.stdin?.end(JSON.stringify({ version: 2, profile, faces: missing, protected: job.protected }));
}

export function fontBundle(profile: Profile, groups: ReturnType<typeof homeFontGroups>) {
  const plans = facePlans(profile, groups);
  const missing: FontFacePlan[] = [];
  const styles: string[] = [];
  const hrefs: string[] = [];
  for (const { face, text, key } of plans) {
    const directory = path.join(homeFontDirectory(), key);
    if (!existsSync(path.join(directory, face + ".woff2"))) {
      missing.push({ face, text, key });
      continue;
    }
    // Protect actively used old versions against cleanup by another process.
    // Refreshing once per hour keeps write volume independent of traffic.
    try {
      if (process.env.BLOG_BUILD_READONLY !== "true" && statSync(directory).mtimeMs < Date.now() - 60 * 60 * 1000) {
        const now = new Date();
        utimesSync(directory, now, now);
      }
    } catch {
      // The file disappeared during cleanup. Keep using the generic font.
      missing.push({ face, text, key });
      continue;
    }
    const href = `/fonts/home/${key}/${face}.woff2`;
    hrefs.push(href);
    const family = face.startsWith("lxgw") ? "LXGW WenKai Lite" : "Noto Serif SC";
    const weight = face.endsWith("600") ? 600 : 400;
    const range = [...text].map(ch => "U+" + ch.charCodeAt(0).toString(16)).join(",");
    styles.push(`@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url("${href}") format("woff2");unicode-range:${range}}`);
  }
  if (missing.length) {
    const keys = plans.map(({ key }) => key);
    generate({ profile, signature: keys.join(":"), missing, protected: keys });
  } else if (process.env.BLOG_BUILD_READONLY !== "true") {
    queue.yeziFontPending?.delete(profile);
  }
  return { css: styles.join(""), hrefs };
}

export function homeFontAssets(settings: Record<string, string>, items: FeedCard[]) {
  return fontBundle("home", homeFontGroups(settings, items));
}

export function homeFonts(settings: Record<string, string>, items: FeedCard[]) {
  return homeFontAssets(settings, items).css;
}
