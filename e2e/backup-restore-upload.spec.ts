import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

const marker = path.join(os.tmpdir(), "yezi-blog-playwright", ".yezi-setup-pending");
const upload = "/api/admin/v1/backups/restore-upload";
const uploadHeaders = { "content-type": "application/gzip" };

test("a fresh site can upload, preview, and restore a downloaded full backup without WebDAV", async ({ page, request }) => {
  expect((await request.post(upload, { headers: uploadHeaders, data: Buffer.from("invalid") })).status()).toBe(401);
  await page.goto("/admin/login");
  await page.getByLabel("管理员密码").fill("e2e-test-password");
  await page.getByRole("button", { name: "进入后台" }).click();
  await expect(page).toHaveURL(/\/admin$/);

  const started = await page.request.post("/api/admin/v1/backups", { data: {} });
  expect(started.status()).toBe(202);
  const id = (await started.json()).data.id;
  await expect.poll(async () => (await (await page.request.get("/api/admin/v1/backups")).json()).data.status).toBe("completed");
  const download = await page.request.get(`/api/admin/v1/backups/download?id=${id}`);
  expect(download.status()).toBe(200);
  const archive = await download.body();
  const created = await page.request.post("/api/admin/v1/posts", {
    data: { title: "Should disappear on restore", slug: "restore-upload-temp", content: "test", status: "draft", cover: null, category: "", tags: "", attachmentIds: [], referenceSnapshots: [] },
  });
  expect(created.status()).toBe(200);
  const postId = (await created.json()).data.id;
  const state = await page.request.get("/api/admin/v1/backups/cloud");
  expect((await state.json()).data.settings.hasPassword).toBe(false);
  expect((await page.request.post(upload, {
    headers: { ...uploadHeaders, origin: "https://other.example" }, data: archive,
  })).status()).toBe(403);

  fs.writeFileSync(marker, "pending\n");
  try {
    await page.goto("/admin");
    await page.getByRole("link", { name: "前往备份恢复" }).click();
    const file = page.getByLabel("上传本地完整备份");
    const send = page.getByRole("button", { name: "上传并预览恢复" });

    await file.setInputFiles({ name: "corrupt.tar.gz", mimeType: "application/gzip", buffer: Buffer.from("not a valid archive") });
    const rejected = page.waitForResponse(response => response.url().endsWith(upload));
    await send.click();
    expect((await rejected).status()).toBe(409);
    expect(fs.existsSync(marker)).toBe(true);
    expect((await page.request.get(`/api/admin/v1/posts/${postId}`)).status()).toBe(200);

    await file.setInputFiles({ name: "blog-backup.tar.gz", mimeType: "application/gzip", buffer: archive });
    await send.click();
    await expect(page.getByRole("heading", { name: "恢复预览 · 校验通过" })).toBeVisible();
    const confirm = page.getByRole("button", { name: "确认恢复数据库与文件" });
    await expect(confirm).toBeDisabled();
    await page.getByLabel("填写“恢复数据”确认覆盖").fill("恢复数据");
    await confirm.click();
    await expect(page.getByText(/数据恢复完成/)).toBeVisible();
    expect(fs.existsSync(marker)).toBe(false);
    await page.getByRole("link", { name: "重新登录后台" }).click();
    await page.getByLabel("管理员密码").fill("e2e-test-password");
    await page.getByRole("button", { name: "进入后台" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    expect((await page.request.get(`/api/admin/v1/posts/${postId}`)).status()).toBe(404);
  } finally {
    fs.rmSync(marker, { force: true });
  }
});
