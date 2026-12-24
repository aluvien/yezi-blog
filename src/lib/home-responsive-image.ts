import type { MomentImageCrop } from "./moment-image-crops";

// Tell the browser the painted width, including any author-selected zoom.
// It applies the device pixel ratio when choosing a srcset candidate.
export function homeThumbnailSizes(columns: 1 | 2 | 3, crop?: MomentImageCrop) {
  const cover = crop?.aspectRatio && crop.originalAspectRatio
    ? Math.max(1, crop.originalAspectRatio / crop.aspectRatio)
    : 1;
  const scale = Math.min(6, (crop?.zoom ?? 1) * cover);
  const width = (inset: number) => `calc((100vw - ${inset}px) * ${scale} / ${columns})`;
  if (columns === 1) return `(max-width: 640px) ${width(70)}, ${Math.ceil(320 * scale)}px`;
  const gap = 8 * (columns - 1);
  return [
    `(max-width: 640px) ${width(70 + gap)}`,
    `(max-width: 900px) ${width(90 + gap)}`,
    `(max-width: 1100px) ${width(450 + gap)}`,
    `${Math.ceil((650 - gap) * scale / columns)}px`,
  ].join(", ");
}

export const HOME_HERO_SIZES = "(max-width: 640px) calc(100vw - 36px), (max-width: 900px) calc(100vw - 56px), (max-width: 1100px) calc(100vw - 417px), 683px";

export function canOptimizeHomeHero(src: string): boolean {
  // Preserve animations, vector images, external URLs and Next internal assets.
  return src.startsWith("/") && !src.startsWith("//") && !src.startsWith("/_next/") && !/\.(?:gif|svg)(?:[?#]|$)/i.test(src);
}
