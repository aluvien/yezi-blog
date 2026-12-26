import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";

test("a private note can be edited, published as a snapshot, restored, withdrawn and trashed", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const run = randomUUID();
  const title = "笔记验收 " + run;
  const first = "第一版正文 " + run;
  const second = "私人草稿 " + run;
  const login = await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } });
  expect(login.ok()).toBeTruthy();
  const editor = page.getByRole("region", { name: "笔记编辑器" });
  const body = editor.getByRole("textbox", { name: "笔记正文" });
  const action = (name: string) => editor.getByRole("button", { name, exact: true });
  const dialog = editor.getByRole("dialog");
  const confirm = (name: string) => dialog.getByRole("button", { name, exact: true });
  const saved = editor.getByRole("status").filter({ hasText: "已保存" });
  let id = 0;
  try {
    await page.goto("/admin/knowledge");
    await page.getByRole("button", { name: "写笔记", exact: true }).click();
    await editor.getByLabel("笔记标题").fill(title);
    await editor.getByLabel("笔记标签").fill("测试，阅读");
    await body.fill(first);
    await expect(saved).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/item=[a-f0-9-]{36}/);
    await expect(page.getByText("所属主题", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /添加关联/ })).toBeVisible();
    const uuid = new URL(page.url()).searchParams.get("item");
    const note = db.prepare("SELECT item_id FROM knowledge_items WHERE uuid=?").get(uuid) as { item_id: number };
    id = note.item_id;
    const publicPath = "/life/notes/" + uuid;
    expect((await request.get(publicPath)).status()).toBe(404);
    await page.reload();
    await expect(body).toContainText(first);
    await expect(editor.getByLabel("笔记标签")).toHaveValue("测试，阅读");
    await action("预览并公开").click();
    await expect(dialog).toContainText(first);
    await expect(dialog).toContainText(title);
    expect((await request.get(publicPath)).status()).toBe(404);
    await confirm("确认公开").click();
    await expect(action("撤回公开")).toBeVisible();
    const published = await request.get(publicPath);
    expect(published.status()).toBe(200);
    expect(await published.text()).toContain(first);

    await body.fill(second);
    await expect(saved).toBeVisible({ timeout: 15_000 });
    const snapshot = await (await request.get(publicPath)).text();
    expect(snapshot).toContain(first);
    expect(snapshot).not.toContain(second);
    await action("历史").click();
    await confirm("查看").first().click();
    await expect(dialog).toContainText(first);
    await confirm("确认恢复").click();
    await expect(dialog).toHaveCount(0);
    await expect(body).toContainText(first);
    await page.reload();
    await expect(body).toContainText(first);
    await action("撤回公开").click();
    await confirm("确认撤回").click();
    await expect(action("预览并公开")).toBeVisible();
    expect((await request.get(publicPath)).status()).toBe(404);
    await action("删除笔记").click();
    await confirm("确认删除").click();
    await expect(editor).toHaveCount(0);
    expect(db.prepare("SELECT id FROM notes WHERE id=?").get(id)).toBeUndefined();
    expect(db.prepare("SELECT id FROM content_trash WHERE type='note' AND title=?").get(title)).toBeTruthy();
  } finally {
    if (id) {
      db.prepare("DELETE FROM notes WHERE id=?").run(id);
      db.prepare("DELETE FROM knowledge_items WHERE type='note' AND item_id=?").run(id);
    }
    db.prepare("DELETE FROM content_trash WHERE type='note' AND title=?").run(title);
    db.close();
  }
});
