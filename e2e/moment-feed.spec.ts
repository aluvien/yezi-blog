import { expect, test } from "@playwright/test";

test("classic moments scroll, filter all pages, open old links and fetch comments on demand", async ({ page }) => {
  test.setTimeout(90_000);
  const login = await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } });
  expect(login.ok()).toBe(true);
  const ids: number[] = [];
  const marker = `分页测试${Date.now()}`;
  try {
    for (let i = 0; i < 24; i++) {
      const response = await page.request.post("/api/admin/v1/moments", {
        data: { content: `${marker} 第${i}条`, tags: i === 0 ? [marker + "旧标签"] : [], images: [] },
      });
      expect(response.ok()).toBe(true);
      ids.push((await response.json()).data.id);
    }
    const first = page.locator(`#moment-${ids[0]}`);
    const commentPath = `/api/moments/${ids[0]}/comments`;
    const requests: string[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === commentPath) requests.push(request.url());
    });
    await page.goto("/moments");
    await expect(page.locator("#bits-list .bit-card")).toHaveCount(20);
    await expect(first).toHaveCount(0);
    await page.locator("#bits-list .bit-card").last().scrollIntoViewIfNeeded();
    await expect(first).toBeAttached();
    const search = page.locator("#classic-bits-search");
    await search.fill("#" + marker + "旧标签");
    await expect(page.locator("#bits-search-status")).toHaveText("显示 1 条絮语");
    await expect(first).toBeVisible();
    await search.fill("");
    await expect(first).toHaveCount(0);
    await page.goto(`/moments#moment-${ids[0]}`);
    await page.reload();
    await expect(first).toBeInViewport();
    expect(requests).toHaveLength(0);
    await first.locator(".classic-bit-card__comment").click();
    await expect(first.locator(".comments-form")).toBeVisible();
    expect(requests).toHaveLength(1);
  } finally {
    for (const id of ids) {
      await page.request.delete(`/api/admin/v1/moments/${id}`);
    }
  }
});
