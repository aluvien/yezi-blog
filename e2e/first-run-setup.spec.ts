import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

const marker = path.join(os.tmpdir(), "yezi-blog-playwright", ".yezi-setup-pending");
const httpsMarker = path.join(path.dirname(marker), ".yezi-https-pending");

test("the first login offers setup and prevents unauthenticated or repeated writes", async ({ page, request }) => {
  fs.writeFileSync(marker, "pending\n");
  fs.writeFileSync(httpsMarker, "pending\n");
  try {
    const held = await request.get("/admin/setup");
    expect(held.status()).toBe(503);
    expect(await held.text()).toContain("等待 HTTPS");
    expect((await request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).status()).toBe(503);
    expect((await request.post("/api/admin/setup", { data: { name: "Waiting" } })).status()).toBe(503);
    expect((await request.post("/api/admin/v1/backups/restore-upload", {
      headers: { "content-type": "application/gzip" }, data: Buffer.from("fixture"),
    })).status()).toBe(503);
    expect((await request.get("/api/health/deploy")).status()).toBe(200);
    fs.unlinkSync(httpsMarker);
    expect((await request.post("/api/admin/setup", { data: { name: "Unauthorized" } })).status()).toBe(401);
    await page.goto("/admin/setup");
    await expect(page).toHaveURL(/\/admin\/login/);
    await page.getByLabel("管理员密码").fill("e2e-test-password");
    await page.getByRole("button", { name: "进入后台" }).click();
    await expect(page).toHaveURL(/\/admin\/setup$/);
    expect((await page.request.post("/api/admin/setup", {
      headers: { origin: "https://other.example" }, data: { name: "Cross origin" },
    })).status()).toBe(403);
    expect((await page.request.post("/api/admin/setup", { data: { name: " " } })).status()).toBe(400);

    await page.getByRole("link", { name: "前往备份恢复" }).click();
    await expect(page).toHaveURL(/\/admin\/settings\/backups\?tab=cloud#backup-restore-upload$/);
    await expect(page.getByRole("heading", { name: "备份恢复", exact: true })).toBeVisible();
    await expect(page.getByLabel("上传本地完整备份")).toBeVisible();
    expect(fs.existsSync(marker)).toBe(true);

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/setup$/);
    await page.getByLabel("站点名称").fill("首次安装测试");
    await page.getByRole("button", { name: "开始使用" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    expect(fs.existsSync(marker)).toBe(false);
    expect((await page.request.post("/api/admin/setup", { data: { name: "Already set" } })).status()).toBe(409);
    const settingsResponse = await page.request.get("/api/admin/v1/settings");
    expect((await settingsResponse.json()).data.site_name).toBe("首次安装测试");
  } finally {
    fs.rmSync(httpsMarker, { force: true });
    fs.rmSync(marker, { force: true });
    await page.request.patch("/api/admin/v1/settings", { data: { site_name: "Yezi's Blog" } });
  }
});
