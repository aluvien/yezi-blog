import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

test("knowledge admin search, batch actions, featured order and mobile filters", async ({ page, request }) => {
  test.setTimeout(90_000);
  const suffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;
  const titleA = `AdminKnowledge${suffix} First`;
  const titleB = `AdminKnowledge${suffix} Second`;
  const topicName = `AdminTopic${suffix}`;
  const ids: number[] = [];
  let topicId = 0;
  expect((await page.request.post("/api/admin/login", { data: { password: "e2e-test-password" } })).ok()).toBeTruthy();
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  try {
    for (const [title, index] of [
      [titleA, "first"],
      [titleB, "second"],
    ]) {
      const url = `https://example.com/${suffix}/${index}`;
      const response = await page.request.post("/api/admin/v1/references", {
        data: { snapshot: { url, canonicalUrl: url, title }, category: "", tags: "" },
      });
      expect(response.ok()).toBeTruthy();
      ids.push((await response.json()).data.id);
    }
    topicId = Number(
      db
        .prepare("INSERT INTO topics(name,slug,visibility,sort_order) VALUES(?,?,'private',0)")
        .run(topicName, `test-${suffix}`).lastInsertRowid,
    );
    expect(db.prepare("SELECT visibility FROM reference_library WHERE id=?").pluck().get(ids[0])).toBe("private");

    await page.goto("/admin");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
    const search = page.getByRole("dialog", { name: "搜索知识库" });
    await expect(search).toBeVisible();
    await search.getByRole("searchbox", { name: "搜索知识库" }).fill(titleA);
    await expect(search.getByRole("button", { name: new RegExp(titleA) })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/admin/references\\?id=${ids[0]}$`));
    await page.getByRole("button", { name: "关闭收藏详情" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
    await expect(search).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();

    await page.goto(`/admin/library?q=${encodeURIComponent(`AdminKnowledge${suffix}`)}`);
    const selectA = page.getByRole("checkbox", { name: `选择 ${titleA}` });
    const selectB = page.getByRole("checkbox", { name: `选择 ${titleB}` });
    await selectA.check();
    await selectB.check();
    await page.getByLabel("选择主题").selectOption(String(topicId));
    await page.getByRole("button", { name: "加入主题" }).click();
    await expect(page.getByRole("status")).toHaveText("已保存");
    await expect.poll(() => db.prepare("SELECT count(*) FROM topic_items WHERE topic_id=?").pluck().get(topicId)).toBe(2);
    await selectA.check();
    await selectB.check();
    await page.getByRole("button", { name: "完成整理" }).click();
    await expect
      .poll(() =>
        db
          .prepare("SELECT count(*) FROM knowledge_items WHERE type='reference' AND item_id IN (?,?) AND inbox=0")
          .pluck()
          .get(...ids),
      )
      .toBe(2);
    await selectA.check();
    await selectB.check();
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByRole("button", { name: "公开收藏" }).click();
    expect(
      db
        .prepare("SELECT count(*) FROM reference_library WHERE id IN (?,?) AND visibility='public'")
        .pluck()
        .get(...ids),
    ).toBe(0);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "公开收藏" }).click();
    await expect
      .poll(() =>
        db
          .prepare("SELECT count(*) FROM reference_library WHERE id IN (?,?) AND visibility='public'")
          .pluck()
          .get(...ids),
      )
      .toBe(2);

    await page.goto(`/admin/life/display?q=${encodeURIComponent(`AdminKnowledge${suffix}`)}`);
    await page.getByLabel(`${titleA}精选位置`).last().selectOption("2");
    await expect
      .poll(() =>
        db.prepare("SELECT featured_order FROM knowledge_items WHERE type='reference' AND item_id=?").pluck().get(ids[0]),
      )
      .toBe(2);
    await page.getByLabel(`${titleB}精选位置`).last().selectOption("1");
    await expect
      .poll(() =>
        db.prepare("SELECT featured_order FROM knowledge_items WHERE type='reference' AND item_id=?").pluck().get(ids[1]),
      )
      .toBe(1);
    await page.goto("/admin/life/display");
    const featured = page.getByRole("heading", { name: "当前精选" }).locator("+ div");
    await expect(featured.getByText(titleA)).toBeVisible();
    await expect(featured.getByText(titleB)).toBeVisible();
    await expect(featured.getByText("收藏 · 公开")).toHaveCount(2);
    await expect(featured.getByRole("button", { name: "加入小记" })).toHaveCount(0);
    const firstTitle = await featured.locator("li a").first().textContent();
    expect(firstTitle).toBe(titleB);
    const visible = await request.get(`/api/v1/references?q=${encodeURIComponent(titleA)}`);
    expect(JSON.stringify(await visible.json())).toContain(titleA);

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/admin/references");
    const advanced = page.locator("details.admin-advanced-filters");
    await expect(advanced).not.toHaveAttribute("open", "");
    await expect(page.getByLabel("搜索收藏")).toBeVisible();
    await advanced.locator("summary").click();
    await expect(page.getByLabel("可见性", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
  } finally {
    // Isolated Playwright DB only. Remove the test topic, references and their soft-deleted indexes.
    if (topicId) db.prepare("DELETE FROM topics WHERE id=?").run(topicId);
    for (const id of ids) {
      db.prepare("DELETE FROM reference_library WHERE id=?").run(id);
      db.prepare("DELETE FROM knowledge_items WHERE type='reference' AND item_id=?").run(id);
    }
    db.close();
  }
});
