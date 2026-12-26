import { expect, test } from "@playwright/test";
import { POSTS_PAGE_SIZE } from "../src/lib/post-pagination";

test("search spans pages, switches scope, opens results by keyboard and protects the private shortcut", async ({ page }) => {
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBe(true);
  const slug = "spring-" + Date.now();
  const title = "春天笔记 " + slug;
  const create = await page.request.post("/api/admin/v1/posts", { data: {
    title, slug, content: "老文章的内容", status: "published", cover: null, tags: "", category: "", attachmentIds: [],
  } });
  expect(create.ok()).toBeTruthy();
  const postId = (await create.json()).data.id;
  const moment = await page.request.post("/api/admin/v1/moments", { data: { content: "春天到了 " + slug, images: [] } });
  const momentId = (await moment.json()).data.id;
  const posts = [postId];
  try {
    for (let index = 0; index < POSTS_PAGE_SIZE; index++) {
      const newer = await page.request.post("/api/admin/v1/posts", { data: {
        title: `最近的随笔 ${index}`, slug: `newer-${Date.now()}-${index}`, content: "近况", status: "published",
        cover: null, tags: "", category: "", attachmentIds: [],
      } });
      expect(newer.ok()).toBeTruthy();
      posts.push((await newer.json()).data.id);
    }
    await page.goto("/posts");
    await expect(page.locator("#classic-entry-list h2")).toHaveCount(POSTS_PAGE_SIZE);
    await expect(page.locator("#classic-entry-list")).not.toContainText(title);
    await page.getByRole("button", { name: "搜索随笔", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "站内搜索" });
    const input = dialog.getByRole("combobox");
    await expect(input).toBeFocused();
    await expect(dialog.getByRole("group", { name: "搜索范围" })).toHaveCount(0);
    await expect(page.locator("#classic-entry-list")).toBeVisible();
    await input.fill("春天");
    await expect(dialog.getByRole("button", { name: "随笔", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#classic-entry-list")).toBeHidden();
    await expect(dialog.getByRole("option").filter({ hasText: title })).toBeVisible();
    await input.fill(slug);
    await expect(dialog.getByRole("option")).toHaveCount(1);
    await expect(dialog.getByRole("option")).toContainText(title);
    await dialog.getByRole("button", { name: "全部", exact: true }).click();
    await expect(dialog.getByRole("option")).toHaveCount(2);
    await input.press("ArrowDown");
    await expect(dialog.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await dialog.getByRole("button", { name: "絮语", exact: true }).click();
    await expect(dialog.getByRole("option")).toContainText("春天到了");
    await dialog.getByRole("button", { name: "查看全部" }).click();
    await expect(page).toHaveURL(new RegExp("/search\\?q=" + slug + "&type=moment"));
    await expect(page.locator("#moment-" + momentId)).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "站内搜索" })).toHaveValue(slug);
    await expect(page.getByRole("heading", { name: "搜索", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "搜索范围" }).selectOption("post");
    await page.getByRole("search").getByRole("button", { name: "搜索" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.locator("#moment-" + momentId)).toHaveCount(0);
    await page.goto("/");
    await page.getByRole("button", { name: "打开搜索" }).focus();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
    await input.fill(title);
    await expect(dialog.getByRole("option")).toContainText(title);
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp("/posts/" + slug + "$"));
    await page.goto("/life?view=mine");
    await expect(page).toHaveURL(/\/admin\/knowledge$/);
    await page.getByRole("heading", { name: "我的知识库", exact: true }).click();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(dialog).toHaveCount(0);
  } finally {
    for (const id of posts) await page.request.delete("/api/admin/v1/posts/" + id);
    await page.request.delete("/api/admin/v1/moments/" + momentId);
  }
});

test("mobile search recovers after an error and keeps focus and results in sync", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  let attempts = 0;
  await page.route("**/api/v1/search?*", async route => {
    if (!attempts++) await route.fulfill({ status: 429, json: {} });
    else await route.fulfill({ json: { data: [{ id: 1, type: "post", title: "春天笔记", date: "2026-03-15", slug: "spring" }], meta: { total: 1 } } });
  });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "打开搜索" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "站内搜索" });
  await dialog.getByRole("combobox").fill("春天");
  await expect(dialog.getByRole("status")).toContainText("频繁");
  await dialog.getByRole("button", { name: "重试" }).click();
  await expect(dialog.getByRole("option")).toContainText("春天笔记");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByRole("combobox").fill("春雨");
  await expect(dialog.getByRole("option")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const viewport of [{ width: 320, height: 600 }, { width: 1024, height: 520 }]) {
  test(`search stays inline with room for keyboard selection at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const data = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1, type: "post", slug: "spring-" + index, date: "2026-03-15",
      title: `春天笔记 ${index} · 这是一篇很长很长的标题，应该在日期前省略`,
    }));
    await page.route("**/api/v1/search?*", route => route.fulfill({ json: { data, meta: { total: 20 } } }));
    await page.goto("/");
    await page.getByRole("button", { name: "打开搜索" }).click();
    const input = page.getByRole("combobox", { name: "搜索随笔和絮语" });
    await expect(input).toBeFocused();
    await expect(page.locator('dialog[open], [aria-modal="true"]:visible')).toHaveCount(0);
    const field = (await input.boundingBox())!;
    const close = (await page.getByRole("button", { name: "关闭搜索" }).boundingBox())!;
    expect(field.x + field.width).toBeLessThanOrEqual(close.x);
    expect(Math.abs(field.y - close.y)).toBeLessThan(8);
    if (viewport.width === 320) {
      const title = (await page.locator(".sidebar__title").boundingBox())!;
      expect(title.x + title.width).toBeLessThanOrEqual(field.x);
    }
    await input.fill("春天");
    const options = page.getByRole("option");
    await expect(options).toHaveCount(8);
    await expect(options.first()).toBeInViewport({ ratio: 0.95 });
    const nav = (await page.locator(".sidebar-public-nav").boundingBox())!;
    expect((await options.first().boundingBox())!.y).toBeGreaterThanOrEqual(nav.y + nav.height);
    await input.press("ArrowUp");
    await expect(options.last()).toHaveAttribute("aria-selected", "true");
    await expect(options.last()).toBeInViewport({ ratio: 0.95 });
    await expect(input).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator("#content").click({ position: { x: 2, y: 2 } });
    await expect(input).toHaveCount(0);
  });
}
