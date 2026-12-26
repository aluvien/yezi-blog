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
    const categories = page.getByRole("navigation", { name: "小记分类" });
    await expect(categories.getByRole("link")).toHaveText([/^全部/, /^收藏引用/, /^GitHub/, /^作品/, /^生活节点/]);
    await expect(page.getByText(/公开浏览|我的知识库/)).toHaveCount(0);
    const search = page.getByRole("search", { name: "搜索公开小记" });
    const toggle = page.getByLabel("搜索小记", { exact: true });
    await expect(search).toBeHidden();
    await expect(toggle).toBeVisible();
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
      await plain.getByLabel("搜索小记", { exact: true }).click();
      await plain.getByRole("searchbox").fill(title);
      await plain.getByRole("searchbox").press("Enter");
      await expect(plain).toHaveURL(/\/life\?q=/);
      await expect(plain.getByRole("link", { name: title })).toBeVisible();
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
    await expect(categories.getByRole("link", { name: /^(笔记|随笔|絮语)/ })).toHaveCount(0);
    await expect(page.getByText(title).first()).toBeVisible();
    await toggle.click();
    const input = search.getByRole("searchbox");
    await expect(input).toBeFocused();
    await input.press("Escape");
    await expect(search).toBeHidden();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+k" : "Control+k");
    await expect(input).toBeFocused();
    await input.fill(title);
    await input.press("Enter");
    await expect(page).toHaveURL(/q=/);
    await expect(page).toHaveURL(new RegExp(`topic=topic-${stamp}`));
    await expect(page.getByText(title).first()).toBeVisible();
    await input.fill(`不存在${stamp}`);
    await search.getByRole("button", { name: "搜索" }).click();
    await expect(page.getByText("没有找到符合条件的内容。")).toBeVisible();
    await input.fill(title);
    await search.getByRole("button", { name: "搜索" }).click();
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

test("public life keeps the archive-style search in its heading and ignores retired tab filters", async ({ page }) => {
  for (const [type, width] of [["notes", 320], ["posts", 390], ["moments", 1280]] as const) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`/life?type=${type}&page=9`);
    const tabs = page.getByRole("navigation", { name: "小记分类" });
    await expect(tabs.getByRole("link", { name: /^全部/ })).toHaveAttribute("aria-current", "page");
    await expect(tabs.getByRole("link", { name: /^(笔记|随笔|絮语)/ })).toHaveCount(0);
    await tabs.getByRole("link", { name: /^作品/ }).click();
    await expect(page).toHaveURL(/\/life\?type=works$/);
    const title = (await page.getByRole("heading", { name: "小记", exact: true }).boundingBox())!;
    const button = page.getByLabel("搜索小记", { exact: true });
    const icon = (await button.boundingBox())!;
    expect(Math.abs(title.y - icon.y)).toBeLessThan(16);
    await button.click();
    const input = page.getByRole("searchbox", { name: "搜索公开内容" });
    const field = (await input.boundingBox())!;
    expect(field.x).toBeGreaterThan(title.x + title.width);
    expect(field.x + field.width).toBeLessThan(icon.x);
    await input.fill("时光");
    await input.press("Enter");
    await expect(page).toHaveURL(/q=.*type=works/);
    await expect(page.getByText("没有找到符合条件的内容。")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("timeline dots follow dates and titles align across kinds, sources and recommendations", async ({ page }) => {
  await page.goto("/life");
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  const tag = "轴" + Date.now().toString().slice(-6);
  const url = "https://example.org/" + tag;
  try {
    db.prepare("INSERT INTO works(title,created_at) VALUES(?,?)").run(tag + "作品", "2026-03-03");
    const addReference = db.prepare(`INSERT INTO reference_library
      (title,url,canonical_url,source_name,recommendation,visibility,saved_at,created_at,updated_at)
      VALUES(?,?,?,?,?,'public',?,?,?)`);
    addReference.run(tag + "书", url, url, "书店", "", "2026-03-02", "2026-03-02", "2026-03-02");
    addReference.run(tag + "一封很长很长的信，写给山那边的朋友", url + "/long", url + "/long",
      "a-very-long-source-name-that-cannot-push-the-title-out-of-place", "在这里读到了春天的故事。",
      "2026-03-01", "2026-03-01", "2026-03-01");

    await page.goto("/life?q=" + encodeURIComponent(tag));
    const rows = page.locator(".classic-life-timeline__item");
    await expect(rows).toHaveCount(3);
    for (const width of [320, 390, 640, 641, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      const layout = await rows.evaluateAll(items => items.map(item => {
        const date = item.querySelector("time")!.getBoundingClientRect();
        const marker = getComputedStyle(item, "::before");
        const y = item.getBoundingClientRect().top + parseFloat(marker.top) + parseFloat(marker.height) / 2
          + new DOMMatrix(marker.transform).m42;
        return {
          dateY: date.y + date.height / 2,
          markerY: y,
          titleX: item.querySelector("h3 > :last-child")!.getBoundingClientRect().x,
          noteX: item.querySelector("p")?.getBoundingClientRect().x,
        };
      }));
      for (const row of layout) {
        expect(Math.abs(row.dateY - row.markerY)).toBeLessThan(1);
        expect(row.titleX).toBeCloseTo(layout[0].titleX, 0);
      }
      expect(layout[2].noteX).toBeCloseTo(layout[2].titleX, 0);
      const [first, second, third] = layout.map(row => row.dateY);
      expect(Math.abs((third - second) - (second - first))).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally {
    db.prepare("DELETE FROM works WHERE title=?").run(tag + "作品");
    db.prepare("DELETE FROM reference_library WHERE canonical_url IN (?,?)").run(url, url + "/long");
    db.close();
  }
});
