import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBeTruthy();
});

test("quick search clears previous choices and respects composition", async ({ page }) => {
  await page.goto("/admin");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
  const dialog = page.getByRole("dialog", { name: "搜索知识库" });
  const search = dialog.getByRole("searchbox", { name: "搜索知识库" });
  await expect(dialog.getByRole("region", { name: "创作" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /备份管理/ })).toBeVisible();
  await search.fill("备份");
  await expect(dialog.getByRole("button", { name: /写文章/ })).toHaveCount(0);
  await search.fill("音乐");
  await expect(dialog.getByRole("button", { name: /备份管理/ })).toHaveCount(0);
  await search.dispatchEvent("compositionstart");
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(dialog).toBeVisible();
  await search.dispatchEvent("compositionend");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/admin\/settings\/music/);
});

test("post sorting retains filters and can be cleared", async ({ page }) => {
  await page.goto("/admin/posts?status=draft&search=example&sort=updated");
  await expect(page.getByLabel("文章排序")).toHaveValue("updated");
  await page.getByLabel("文章排序").selectOption("title");
  await page.getByRole("button", { name: "应用筛选" }).click();
  await expect(page).toHaveURL(/status=draft/);
  await expect(page).toHaveURL(/search=example/);
  await expect(page).toHaveURL(/sort=title/);
  await page.getByRole("link", { name: "清除筛选" }).click();
  await expect(page).toHaveURL(/\/admin\/posts$/);
});

test("dashboard puts tasks before recent posts on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  const tasks = page.getByRole("region", { name: "待办", exact: true });
  const recent = page.getByRole("region", { name: "最近编辑" });
  expect((await tasks.boundingBox())!.y).toBeLessThan((await recent.boundingBox())!.y);
  await expect(tasks.getByRole("link", { name: /待审核评论/ })).toHaveAttribute("href", "/admin/comments?status=pending");
});


test("changing a knowledge query removes stale results before Enter", async ({ page }) => {
  const title = `StaleSearch${Date.now()}`;
  const url = `https://example.com/${title}`;
  const response = await page.request.post("/api/admin/v1/references", { data: { snapshot: { url, canonicalUrl: url, title }, category: "", tags: "" } });
  expect(response.ok()).toBeTruthy();
  const id = (await response.json()).data.id;
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  try {
    await page.goto("/admin");
    await page.getByRole("button", { name: "搜索知识库" }).click();
    const dialog = page.getByRole("dialog", { name: "搜索知识库" });
    const search = dialog.getByRole("searchbox", { name: "搜索知识库" });
    await search.fill(title);
    await expect(dialog.getByRole("button", { name: new RegExp(title) })).toBeVisible();
    await search.fill(`${title}missing`);
    await expect(dialog.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
    await search.press("Enter");
    await expect(dialog).toBeVisible();
  } finally {
    db.prepare("DELETE FROM reference_library WHERE id=?").run(id);
    db.prepare("DELETE FROM knowledge_items WHERE type='reference' AND item_id=?").run(id);
    db.close();
  }
});
