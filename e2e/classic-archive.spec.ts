import { expect, test } from "@playwright/test";

test("classic archive keeps server-rendered links, instant filtering and tag navigation", async ({ page }) => {
  const login = await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } });
  expect(login.ok()).toBe(true);
  const slug = `archive-check-${Date.now()}`;
  const created = await page.request.post("/api/admin/v1/posts", { data: {
    title: slug, slug, cover: null, content: "正文不应进入归档列表", tags: "行记", category: "", status: "published", attachmentIds: [],
  } });
  expect(created.ok()).toBe(true);
  const id = (await created.json()).data.id;
  try {
    const html = await (await page.request.get("/archives")).text();
    expect(html).toContain(`href="/posts/${slug}"`);
    expect(html).not.toContain("正文不应进入归档列表");
    expect(html).not.toContain("site-sidebar-stat");
    await page.goto("/archives");
    await expect(page.locator('link[href="/fonts/chiron/css/vf.css"]')).toHaveCount(0);
    const card = page.locator(`[data-slug="${slug}"]`);
    await page.getByRole("button", { name: "搜索归档" }).click();
    const search = page.getByRole("textbox", { name: "搜索归档" });
    await search.fill("不存在的标题");
    await expect(card).toBeHidden();
    await search.fill(slug);
    await expect(card).toBeVisible();
    await card.getByRole("link", { name: "#行记" }).click();
    await expect(page.locator(".entry-tag-current__pill")).toHaveText("#行记");
    await card.getByRole("link", { name: slug }).click();
    await expect(page.locator("h1")).toHaveText(slug);
    await page.goto("/search?q=archive");
    await expect(page.locator('head link[href="/fonts/chiron/css/vf.css"]')).toHaveCount(1);
  } finally {
    await page.request.delete(`/api/admin/v1/posts/${id}`);
  }
});
