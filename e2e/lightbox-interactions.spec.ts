import { expect, test } from "@playwright/test";

test("home lightbox closes without navigating and restores focus; only nearby originals are mounted", async ({ page }) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/0sAAAAASUVORK5CYII=", "base64");
  await page.route(/lightbox-\d+\.png/, route => route.fulfill({ contentType: "image/png", body: png }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBe(true);
  const response = await page.request.post("/api/admin/v1/moments", { data: {
    content: "灯箱交互测试", images: Array.from({ length: 5 }, (_, i) => `/uploads/lightbox-${i}.png`),
  } });
  expect(response.ok()).toBe(true);
  const { data } = await response.json();
  try {
    await page.goto("/");
    const trigger = page.locator(`#moment-${data.id} .bit-media button`).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "图片预览" });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("img")).toHaveCount(2);
    await page.keyboard.press("ArrowRight");
    await expect(dialog.locator("img")).toHaveCount(3);
    await expect(dialog).toContainText("2 / 5");
    await dialog.click({ position: { x: 10, y: 10 } });
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  } finally {
    await page.request.delete(`/api/admin/v1/moments/${data.id}`);
  }
});
