import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

test("public small notes show only the published version and support shared filters", async ({ page, request, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The test server owns an isolated database under the Playwright temporary root.
  await page.goto("/life");
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  const stamp = `${Date.now()}`;
  const title = `公开笔记${stamp}`;
  const secret = `私人未发布改动${stamp}`;
  let noteId = 0;
  let topicId = 0;
  const extraIds: number[] = [];
  try {
    noteId = Number(
      db
        .prepare(
          `INSERT INTO notes(title,markdown,doc,tags,created_at,updated_at,published_title,published_markdown,published_at)
      VALUES(?,?,?,'[]',datetime('now'),datetime('now'),?,?,datetime('now'))`,
        )
        .run(secret, secret, "", title, "这是已公开的正文").lastInsertRowid,
    );
    const uuid = (
      db.prepare("SELECT uuid FROM knowledge_items WHERE type='note' AND item_id=?").get(noteId) as { uuid: string }
    ).uuid;
    topicId = Number(
      db
        .prepare("INSERT INTO topics(name,slug,visibility,sort_order) VALUES(?,?,'public',0)")
        .run(`主题${stamp}`, `topic-${stamp}`).lastInsertRowid,
    );
    db.prepare("INSERT INTO topic_items(topic_id,type,item_id) VALUES(?,'note',?)").run(topicId, noteId);
    db.prepare("UPDATE knowledge_items SET featured_order=2 WHERE uuid=?").run(uuid);
    for (const [order, suffix] of [
      [1, "首先"],
      [3, "最后"],
    ] as const) {
      const extraTitle = `精选${suffix}${stamp}`;
      const id = Number(
        db
          .prepare(
            `INSERT INTO notes(title,markdown,doc,tags,created_at,updated_at,published_title,published_markdown,published_at)
        VALUES(?,?,?,'[]',datetime('now'),datetime('now'),?,?,datetime('now'))`,
          )
          .run(extraTitle, extraTitle, "", extraTitle, extraTitle).lastInsertRowid,
      );
      extraIds.push(id);
      db.prepare("UPDATE knowledge_items SET featured_order=? WHERE type='note' AND item_id=?").run(order, id);
    }
    await page.goto("/life");
    await expect(page.getByRole("heading", { name: "精选", exact: true })).toBeVisible();
    // The timeline must already have its final title styles before hydration.
    const heading = ".classic-life-timeline__content > h3";
    await expect(page.locator(heading).first()).toHaveCSS("font-weight", "600");
    const plain = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    try {
      await plain.goto(page.url());
      const first = plain.locator(heading).first();
      await expect(first).toBeVisible();
      await expect(first).toHaveCSS("font-weight", "600");
      await expect(first).toHaveCSS("font-family", /Noto Serif SC/);
      await expect(plain.getByText(secret)).toHaveCount(0);
    } finally {
      await plain.close();
    }
    const featuredTitles = await page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "精选", exact: true }) })
      .locator("li")
      .allTextContents();
    expect(featuredTitles).toHaveLength(3);
    expect(featuredTitles[0]).toContain(`精选首先${stamp}`);
    expect(featuredTitles[1]).toContain(title);
    expect(featuredTitles[2]).toContain(`精选最后${stamp}`);
    await expect(page.getByText(title).first()).toBeVisible();
    await expect(page.getByText(secret)).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "按主题筛选" })
      .getByRole("link", { name: `主题${stamp}` })
      .click();
    await expect(page).toHaveURL(new RegExp(`topic=topic-${stamp}`));
    await page.getByRole("navigation", { name: "小记分类" }).getByRole("link", { name: /^笔记/ }).click();
    await expect(page).toHaveURL(/type=notes/);
    await expect(page.getByText(title).first()).toBeVisible();
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("searchbox").fill(title);
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("button", { name: "搜索" }).click();
    await expect(page).toHaveURL(/q=/);
    await expect(page.getByText(title).first()).toBeVisible();
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("searchbox").fill(`不存在${stamp}`);
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("button", { name: "搜索" }).click();
    await expect(page.getByText("没有找到符合条件的内容。")).toBeVisible();
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("searchbox").fill(title);
    await page.getByRole("search", { name: "搜索公开小记" }).getByRole("button", { name: "搜索" }).click();
    await page.getByRole("link", { name: title }).first().click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("这是已公开的正文")).toBeVisible();
    await expect(page.getByText(secret)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    db.prepare("UPDATE notes SET published_at=NULL WHERE id=?").run(noteId);
    expect((await request.get(`/life/notes/${uuid}`)).status()).toBe(404);
  } finally {
    if (topicId) db.prepare("DELETE FROM topics WHERE id=?").run(topicId);
    for (const id of extraIds) db.prepare("DELETE FROM notes WHERE id=?").run(id);
    if (noteId) db.prepare("DELETE FROM notes WHERE id=?").run(noteId);
    db.close();
  }
});
