import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, statSync, utimesSync } from "node:fs";
import path from "node:path";
import { fontSourceVersions, homeFontCharacters } from "./font-styles.generated";
import type { FeedCard } from "./mobile-feed";
import { stripMarkdown } from "./markdown";
import { homeFontDirectory, notifyHomeEdit } from "./home-font-refresh";

// A compact lookup avoids scanning the entire CJK repertoire for each character.
const common = new Uint8Array(0xa000 - 0x4e00);
for (const ch of homeFontCharacters) common[ch.charCodeAt(0) - 0x4e00] = 1;

function unique(text: string, limit: number) {
  const characters = new Set<string>();
  for (const ch of text) {
    if (common[ch.charCodeAt(0) - 0x4e00]) characters.add(ch);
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
    "lxgw-wenkai-lite": unique(copy, 192),
    "noto-serif-sc-400": unique("跳到内容随笔絮语小记归档关于发布于" + name + intro + author + (settings.footer_text || "认真写字，也认真生活。").slice(0, 100), 128),
    "noto-serif-sc-600": unique(titles, 96),
  };
}

const queue = globalThis as typeof globalThis & {
  yeziFontJob?: string;
  yeziFontDirty?: boolean;
  yeziFontRetry?: number;
};

type FontFacePlan = { face: string; text: string; key: string };

function facePlans(groups: ReturnType<typeof homeFontGroups>): FontFacePlan[] {
  return Object.entries(groups).filter(([, text]) => text).map(([face, text]) => ({
    face,
    text,
    key: createHash("sha256").update("v4:" + fontSourceVersions[face as keyof typeof fontSourceVersions] + ":" + face + ":" + text).digest("hex").slice(0, 24),
  }));
}

function generate(plans: FontFacePlan[], missing: FontFacePlan[]) {
  const signature = plans.map(({ key }) => key).join(":");
  if (queue.yeziFontJob) {
    if (signature !== queue.yeziFontJob) queue.yeziFontDirty = true;
    return;
  }
  if (Date.now() < (queue.yeziFontRetry ?? 0) || process.env.BLOG_BUILD_READONLY === "true") return;
  queue.yeziFontJob = signature;
  // This short job finishes before tiered WASM compilation pays for itself.
  const worker = execFile(process.execPath, [
    "--liftoff-only", "--max-old-space-size=48", "--max-semi-space-size=2", path.join(process.cwd(), "runtime/home-fonts.mjs"),
    homeFontDirectory(),
  ], { timeout: 30_000, env: { NODE_ENV: "production" } }, (error) => {
    delete queue.yeziFontJob;
    if (error) {
      queue.yeziFontRetry = Date.now() + 60_000;
      console.warn("[fonts] 首页字体生成失败，继续使用通用分片", error.message);
    }
    if (queue.yeziFontDirty) {
      delete queue.yeziFontDirty;
      notifyHomeEdit();
    }
  });
  worker.stdin?.on("error", () => { /* execFile reports worker failure. */ });
  worker.stdin?.end(JSON.stringify({ version: 2, faces: missing, protected: plans.map(({ key }) => key) }));
}

export function homeFonts(settings: Record<string, string>, items: FeedCard[]) {
  const plans = facePlans(homeFontGroups(settings, items));
  const missing: FontFacePlan[] = [];
  const styles: string[] = [];
  for (const { face, text, key } of plans) {
    const directory = path.join(homeFontDirectory(), key);
    if (!existsSync(path.join(directory, face + ".woff2"))) {
      missing.push({ face, text, key });
      continue;
    }
    // Protect actively used old versions against cleanup by another process.
    // Refreshing once per hour keeps write volume independent of traffic.
    try {
      if (statSync(directory).mtimeMs < Date.now() - 60 * 60 * 1000) {
        const now = new Date();
        utimesSync(directory, now, now);
      }
    } catch {
      // The file disappeared during cleanup. Keep using the generic font.
      missing.push({ face, text, key });
      continue;
    }
    const href = `/fonts/home/${key}/${face}.woff2`;
    const family = face.startsWith("lxgw") ? "LXGW WenKai Lite" : "Noto Serif SC";
    const weight = face.endsWith("600") ? 600 : 400;
    const range = [...text].map(ch => "U+" + ch.charCodeAt(0).toString(16)).join(",");
    styles.push(`@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url("${href}") format("woff2");unicode-range:${range}}`);
  }
  if (missing.length) generate(plans, missing);
  return styles.join("");
}
