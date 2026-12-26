import { expect, test } from "@playwright/test";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/0sAAAAASUVORK5CYII=", "base64");
test("moment uploads continue after failure, retry in place, and support keyboard sorting", async ({ page }) => {
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBe(true);
  await page.goto("/admin/moments/new");
  await page.getByLabel("保留原图").check();
  await page.route(/\/(first|second|third)\.png$/, route => route.fulfill({ contentType: "image/png", body: png }));
  const attempts: string[] = [];
  await page.route("**/api/admin/upload", async route => {
    const body = route.request().postData() ?? "";
    const filename = body.match(/filename="([^"]+)"/)?.[1] ?? "";
    const fail = filename === "second.png" && !attempts.includes(filename);
    attempts.push(filename);
    if (fail) {
      await route.fulfill({ status: 500, json: { error: "模拟失败" } });
    } else {
      await route.fulfill({ json: { path: `/${filename}` } });
    }
  });
  await page.locator('input[type="file"]').setInputFiles([
    { name: "first.png", mimeType: "image/png", buffer: png },
    { name: "second.png", mimeType: "image/png", buffer: png },
    { name: "third.png", mimeType: "image/png", buffer: png },
  ]);
  await expect(page.getByText("模拟失败")).toBeVisible();
  await expect(page.getByRole("button", { name: "发布", exact: true })).toBeDisabled();
  await expect(page.getByAltText("图片 1")).toHaveAttribute("src", "/first.png");
  await expect(page.getByAltText("图片 3")).toHaveAttribute("src", "/third.png");
  await page.getByRole("button", { name: "重试" }).click();
  await expect(page.getByAltText("图片 2")).toHaveAttribute("src", "/second.png");
  expect(attempts.sort()).toEqual(["first.png", "second.png", "second.png", "third.png"]);
  await expect(page.getByRole("button", { name: "发布", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "排序图片 1" }).focus();
  const position = page.locator('[id^="DndLiveRegion"]');
  // The keyboard sensor attaches on the next task. Wait for its initial
  // drop target before sending the first movement key.
  await page.keyboard.press("Space", { delay: 40 });
  await expect(page.getByRole("button", { name: "排序图片 1" })).toHaveAttribute("aria-pressed", "true");
  await expect(position).toContainText("移动到第 1 张");
  await page.keyboard.press("ArrowRight");
  await expect(position).toContainText("移动到第 2 张");
  await page.keyboard.press("Space");
  await expect(page.getByAltText("图片 1")).toHaveAttribute("src", "/second.png");
  await expect(page.getByAltText("图片 2")).toHaveAttribute("src", "/first.png");
  await page.getByRole("button", { name: "移除图片 2" }).click();
  await expect(page.getByText("最多 9 张，已选 2 张", { exact: false })).toBeVisible();
  await expect(page.getByAltText("图片 2")).toHaveAttribute("src", "/third.png");
});
