import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test("preview Markdown before private import, download and recheck a complete package", async ({ page, request }) => {
  test.setTimeout(60_000);
  const title = "导入验收" + randomUUID();
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const count = () =>
    db
      .prepare("SELECT count(*) FROM notes WHERE markdown LIKE ?")
      .pluck()
      .get("%" + title + "%");
  try {
    const endpoint = "/api/admin/knowledge/transfer?format=bundle";
    expect((await request.get(endpoint)).status()).toBe(401);
    expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBeTruthy();
    await page.goto("/admin/transfer");
    const picker = page.getByLabel("选择文件", { exact: true });
    const preview = page.getByRole("heading", { name: "导入预览" });
    await picker.setInputFiles({
      name: title + ".md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# " + title + "\n\n" + title),
    });
    await expect(preview).toBeVisible();
    expect(count()).toBe(0);
    await page.getByRole("button", { name: "确认私密导入" }).click();
    await expect(page.getByRole("status").filter({ hasText: "已导入 1 条资料" })).toBeVisible();
    expect(count()).toBe(1);
    expect(await (await request.get("/life")).text()).not.toContain(title);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "下载完整知识包" }).click();
    const file = await download;
    const saved = test.info().outputPath(file.suggestedFilename());
    await file.saveAs(saved);
    await picker.setInputFiles(saved);
    await expect(preview).toBeVisible();
    await expect(page.getByText(/重复 [1-9]/)).toBeVisible();
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await expect(preview).toHaveCount(0);
    expect(count()).toBe(1);
  } finally {
    db.prepare("DELETE FROM notes WHERE markdown LIKE ?").run("%" + title + "%");
    db.close();
  }
});
