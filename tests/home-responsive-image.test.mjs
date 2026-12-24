import test from "node:test";
import assert from "node:assert/strict";
import { canOptimizeHomeHero, homeThumbnailSizes } from "../src/lib/home-responsive-image.ts";

test("hero optimization preserves animated, vector and nonlocal images", () => {
  assert.equal(canOptimizeHomeHero("/uploads/封面 image.jpg?version=1"), true);
  for (const src of ["/uploads/a.GIF?x=1", "/uploads/a.svg#icon", "https://example.com/a.jpg", "//example.com/a.jpg", "/_next/image?a=b", "data:image/png;base64,abc"]) {
    assert.equal(canOptimizeHomeHero(src), false, src);
  }
});

test("thumbnail sizes account for mobile card width, grid gaps, crop and zoom", () => {
  assert.match(homeThumbnailSizes(1), /max-width: 640px.*100vw - 70px.*320px$/);
  assert.match(homeThumbnailSizes(2), /100vw - 78px.*321px$/);
  assert.match(homeThumbnailSizes(3), /100vw - 86px.*212px$/);
  const crop = { x: 0.5, y: 0.5, zoom: 1.5, originalAspectRatio: 2, aspectRatio: 1 };
  assert.match(homeThumbnailSizes(1, crop), /960px$/);
});
