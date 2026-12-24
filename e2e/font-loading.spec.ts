import { expect, test } from "@playwright/test";

for (const javaScriptEnabled of [true, false]) {
  test.describe(javaScriptEnabled ? "dynamic font styles" : "noscript font styles", () => {
    test.use({ javaScriptEnabled });

    test("navigation and extended CJK glyphs use the original font families", async ({ page }) => {
      await page.goto("/");
      const faces = await page.evaluate(async () => {
        const samples = [
          ['400 16px "LXGW WenKai Lite"', "首"],
          ['400 16px "LXGW WenKai Lite"', "\u3401"],
          ['400 16px "Noto Serif SC"', "\u3400"],
          ['600 16px "Noto Serif SC"', "\u3400"],
        ];
        return Promise.all(samples.map(async ([font, text]) => {
          const loaded = await document.fonts.load(font, text);
          return loaded.map((face) => [face.family, face.weight, face.status]);
        }));
      });
      expect(faces).toEqual([
        [["LXGW WenKai Lite", "400", "loaded"]],
        [["LXGW WenKai Lite", "400", "loaded"]],
        [["Noto Serif SC", "400", "loaded"]],
        [["Noto Serif SC", "600", "loaded"]],
      ]);
    });
  });
}

test("published homepage fonts decode and ordinary article navigation still works", async ({ page, browser }) => {
  const login = await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } });
  expect(login.ok()).toBe(true);
  const slug = `font-preview-${Date.now()}`;
  const result = await page.request.post("/api/admin/v1/posts", { data: {
    title: "春风又绿江南岸", slug, content: "明月何时照我还。", cover: null, category: "诗词",
    tags: "", attachmentIds: [], status: "published",
  } });
  expect(result.ok()).toBe(true);
  const id = (await result.json()).data.id;
  try {
    await expect.poll(async () => {
      const html = await (await page.request.get("/")).text();
      return /\/fonts\/home\/[a-f0-9]{24}\/noto-serif-sc-600\.woff2/.test(html);
    }, { timeout: 15_000 }).toBe(true);
    await page.goto("/");
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      const resources = performance.getEntriesByType("resource").filter(entry => entry.name.includes("/fonts/home/"));
      return {
        count: resources.length,
        errors: Array.from(document.fonts).filter(face => face.status === "error").length,
      };
    });
    expect(loaded.errors).toBe(0);
    expect(loaded.count).toBeGreaterThanOrEqual(3);
    // A streamed fallback can contain the right text and fonts in a hidden
    // tree. Check the actual card before any reveal script can run.
    const plain = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      await plain.goto(page.url());
      const card = plain.locator(`.classic-home-feed a[href="/posts/${slug}"]`);
      await expect(card).toBeVisible();
      await expect(card.locator(".list-item__title")).toHaveText("春风又绿江南岸");
      await expect(plain.locator("#content .site-route-loading")).toHaveCount(0);
    } finally {
      await plain.close();
    }
    await page.locator(`a[href="/posts/${slug}"]`).first().click();
    await expect(page.locator("h1")).toHaveText("春风又绿江南岸");
    await page.goBack();
    await expect(page.locator(".classic-home-feed")).toBeVisible();
  } finally {
    await page.request.delete(`/api/admin/v1/posts/${id}`);
  }
});
