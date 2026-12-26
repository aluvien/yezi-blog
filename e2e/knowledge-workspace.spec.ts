import { test, expect } from "@playwright/test";
import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";

test("quick notes, connections, private search and mobile workspace", async ({ page, request }, info) => {
  test.setTimeout(75000);
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBeTruthy();
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  const stamp = new Date().toISOString();
  const seed = [
    "如何给博客做一次性能体检",
    "阅读摘录 · 看见一座城市",
    "从收藏走到写作",
    "给第一次独自旅行的自己",
    "周末读书清单",
  ];
  const ids: number[] = [];
  const uid = () =>
    db.prepare("SELECT uuid FROM knowledge_items WHERE type='note' AND item_id=?").pluck().get(ids[0]) as string;
  const title = "重新梳理个人知识库 " + Date.now();
  try {
    for (const [i, label] of seed.entries()) {
      const id = Number(
        db
          .prepare(
            "INSERT INTO notes(title,markdown,created_at,updated_at,published_title,published_markdown,published_at) VALUES(?,?,?,?,?,?,?)",
          )
          .run(label, "笔记内容", stamp, stamp, label, "笔记内容", i === 4 ? null : stamp).lastInsertRowid,
      );
      ids.push(id);
    }
    db.prepare("UPDATE knowledge_items SET featured_order=1 WHERE uuid=?").run(uid());
    for (const width of [1366, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [name, route] of [
        ["life", "/life"],
        ["mine", "/admin/knowledge"],
        ["edit", "/admin/knowledge?item=" + uid()],
      ]) {
        await page.goto(route);
        if (name === "life") {
          await expect(page.getByText(/公开浏览|我的知识库/)).toHaveCount(0);
          await expect(page.locator('a[href*="view=mine"], a[href^="/admin/knowledge"], [data-workspace]')).toHaveCount(0);
        } else {
          await expect(page.locator("#admin-content [data-workspace]")).toBeVisible();
          await expect(page.getByRole("navigation", { name: "浏览模式" })).toHaveCount(0);
        }
        if (name === "edit") await expect(page.getByLabel("笔记标题")).toHaveValue(seed[0]);
        await page.evaluate(() => document.fonts.ready);
        if (name === "edit" && width === 1366) {
          expect(await page.locator("[data-workspace]").evaluate((el) => el.clientWidth)).toBeGreaterThan(900);
        }
        await page.screenshot({ path: info.outputPath(name + width + ".png") });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          name + " " + width,
        ).toBeLessThanOrEqual(1);
      }
    }
    await page.goto("/life?view=mine&tab=all&item=" + uid());
    await expect(page).toHaveURL(/\/admin\/knowledge\?/);
    expect(new URL(page.url()).searchParams.get("tab")).toBe("all");
    await expect(page.getByLabel("笔记标题")).toHaveValue(seed[0]);
    await page.goto("/admin");
    await page.getByRole("button", { name: "打开后台菜单" }).click();
    await page.getByRole("navigation", { name: "后台导航" }).getByRole("link", { name: "我的知识库" }).click();
    await expect(page).toHaveURL(/\/admin\/knowledge$/);
    await page.getByRole("button", { name: "快速记录" }).click();
    await page.getByLabel("随手记下想法").fill(title + "\n把收藏和思考放在一起");
    await page.getByRole("button", { name: "保存记录" }).click();
    await page.getByRole("button", { name: "打开资料" }).click();
    await expect(page.getByLabel("笔记标题")).toHaveValue(title);
    await page.getByRole("button", { name: /添加关联/ }).click();
    await page.getByLabel("查找关联内容").fill(seed[0]);
    const section = page.getByRole("region", { name: "相关内容" });
    await section.getByRole("button", { name: "搜索", exact: true }).click();
    await section.getByRole("button", { name: seed[0] }).click();
    await section.getByRole("link", { name: seed[0] }).click();
    await expect(page).toHaveURL(/\/admin\/knowledge\?item=/);
    await expect(section.getByRole("link", { name: title })).toBeVisible();
    expect(await (await request.get("/life")).text()).not.toContain(title);
    await page.goto("/admin/posts/new?note=" + uid());
    await expect(page.getByPlaceholder("文章标题")).toHaveValue(seed[0]);
    await expect(page.getByPlaceholder("# 开始写作…")).toHaveValue("笔记内容");
  } finally {
    for (const id of ids) db.prepare("DELETE FROM notes WHERE id=?").run(id);
    db.prepare("DELETE FROM notes WHERE title=?").run(title);
    db.close();
  }
});
