import Database from "better-sqlite3";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const password = "e2e-test-password";

async function saveVisibility(page: Page, id: number, visibility: "private" | "public", note: string) {
  await page.goto(`/admin/references?id=${id}`);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("私人备注").fill(note);
  await dialog.getByLabel("可见性").selectOption(visibility);
  await dialog.getByRole("button", { name: "保存修改" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "已保存" })).toBeVisible();
}

test("topics organize articles and references while respecting private visibility", async ({ page, request }) => {
  test.setTimeout(90_000);
  const suffix = `${Date.now()}${Math.floor(Math.random() * 10000)}`;
  const unique = `knowledge${suffix}`;
  const topicName = `Knowledge ${suffix}`;
  const postTitle = `${unique} post`;
  const referenceTitle = `${unique} reference`;
  const note = `private-note-${suffix}`;
  let postId = 0;
  let referenceId = 0;
  let topicId = 0;

  expect((await request.get("/api/admin/library/export?format=json")).status()).toBe(401);
  expect((await page.request.post("/api/admin/login", { data: { password } })).ok()).toBeTruthy();
  try {
    const post = await page.request.post("/api/admin/v1/posts", {
      data: {
        title: postTitle,
        slug: `${unique}-post`,
        content: "Knowledge test article",
        cover: null,
        category: "",
        tags: "",
        attachmentIds: [],
        referenceSnapshots: [],
        status: "published",
      },
    });
    expect(post.ok()).toBeTruthy();
    postId = (await post.json()).data.id;
    const url = `https://example.com/${unique}`;
    const reference = await page.request.post("/api/admin/v1/references", {
      data: {
        snapshot: {
          url,
          canonicalUrl: url,
          title: referenceTitle,
          source: "Example",
          author: "",
          publishedAt: "",
          cover: "",
          description: "",
          summary: "A public article summary",
          keyPoints: [],
        },
        category: "",
        tags: "",
      },
    });
    expect(reference.ok()).toBeTruthy();
    referenceId = (await reference.json()).data.id;
    await saveVisibility(page, referenceId, "private", note);

    await page.goto("/admin/topics");
    const create = page.locator("details").filter({ has: page.getByText("＋ 新建主题", { exact: true }) });
    if ((await create.getAttribute("open")) === null) await create.locator("summary").click();
    await create.getByLabel("主题名称").fill(topicName);
    await create.getByLabel("主题可见性").selectOption("public");
    await create.getByRole("button", { name: "创建主题" }).click();
    await expect(page).toHaveURL(/\/admin\/topics\?id=\d+/);
    topicId = Number(new URL(page.url()).searchParams.get("id"));
    expect(topicId).toBeGreaterThan(0);

    // Search the common unique title and add the article and reference in one operation.
    await page.goto(`/admin/topics?id=${topicId}&q=${unique}`);
    await page.getByLabel(`选择 ${postTitle}`).check();
    await page.getByLabel(`选择 ${referenceTitle}`).check();
    await Promise.all([
      page.waitForResponse(
        (response) => response.request().method() === "POST" && response.url().includes("/admin/topics"),
      ),
      page.getByRole("button", { name: "加入此主题" }).click(),
    ]);
    await page.goto(`/admin/topics?id=${topicId}&scope=members&q=${unique}`);
    await expect(page.getByText(postTitle)).toBeVisible();
    await expect(page.getByText(referenceTitle)).toBeVisible();

    await page.goto("/life");
    const topicLink = page.getByRole("navigation", { name: "按主题筛选" }).getByRole("link", { name: topicName });
    await topicLink.click();
    await expect(page.getByText(postTitle)).toBeVisible();
    await expect(page.getByText(referenceTitle)).toHaveCount(0);
    await expect(page.getByText(note)).toHaveCount(0);
    const topicUrl = page.url();
    const publicReferences = await request.get(`/api/v1/references?q=${encodeURIComponent(unique)}`);
    expect(publicReferences.ok()).toBeTruthy();
    expect(JSON.stringify(await publicReferences.json())).not.toContain(referenceTitle);
    const privateLife = await request.get("/api/v1/life?limit=50");
    expect(JSON.stringify(await privateLife.json())).not.toContain(referenceTitle);

    await saveVisibility(page, referenceId, "public", note);
    await page.goto(topicUrl);
    await expect(page.getByText(referenceTitle)).toBeVisible();
    await expect(page.getByText(note)).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "小记分类" })
      .getByRole("link", { name: /收藏引用/ })
      .click();
    await expect(page.getByText(referenceTitle)).toBeVisible();
    await expect(page.getByText(postTitle)).toHaveCount(0);
    const publicResult = await request.get(`/api/v1/references?q=${encodeURIComponent(unique)}`);
    const publicJson = JSON.stringify(await publicResult.json());
    expect(publicJson).toContain(referenceTitle);
    expect(publicJson).not.toContain(note);
    const lifeJson = JSON.stringify(await (await request.get("/api/v1/life?limit=50")).json());
    expect(lifeJson).toContain(referenceTitle);
    expect(lifeJson).not.toContain(note);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(topicUrl);
    await expect(page.getByText(referenceTitle)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
    await page.goto(`/admin/topics?id=${topicId}&scope=members&q=${unique}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBeTruthy();
  } finally {
    if (topicId) {
      await page.goto(`/admin/topics?id=${topicId}`);
      const editor = page.locator("details").filter({ has: page.getByText(`编辑「${topicName}」`, { exact: true }) });
      await editor.locator("summary").click();
      await editor.getByLabel("确认移除原主题").check();
      await editor.getByRole("button", { name: "确认操作" }).click();
    }
    if (referenceId) expect((await page.request.delete(`/api/admin/v1/references/${referenceId}`)).ok()).toBeTruthy();
    if (postId) expect((await page.request.delete(`/api/admin/v1/posts/${postId}`)).ok()).toBeTruthy();
  }
});

test("mobile library tools, export and recovery preserve privacy and avoid horizontal overflow", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 360, height: 800 });
  expect((await page.request.post("/api/admin/login", { data: { password } })).ok()).toBeTruthy();
  const title = "PrivateLibrary".repeat(6) + Date.now();
  const url = "https://example.com/" + title;
  const seed = await page.request.post("/api/admin/v1/references", {
    data: { snapshot: { url, canonicalUrl: url, title }, category: "", tags: "" },
  });
  expect(seed.ok()).toBeTruthy();
  const id = (await seed.json()).data.id;
  for (const route of ["references", "references?id=" + id, "topics", "organize", "maintenance", "trash", "capture"]) {
    const response = await page.goto("/admin/" + route);
    expect(response?.status(), route).toBe(200);
    await expect(page.getByRole("main").locator("h1").first()).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(route.split("?")[0] + (route.includes("?") ? "-detail" : "") + "-mobile.png"),
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), route).toBe(true);
  }
  const exported = await page.request.get("/api/admin/library/export?format=json");
  expect(
    (await exported.json()).some((r: { id: number; visibility: string }) => r.id === id && r.visibility === "private"),
  ).toBeTruthy();
  expect((await page.request.delete("/api/admin/v1/references/" + id)).ok()).toBeTruthy();
  await page.goto("/admin/trash");
  const row = page.locator("section").filter({ hasText: title });
  await row.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(row).toHaveCount(0);
  const restored = await page.request.get("/api/admin/v1/references/" + id);
  expect((await restored.json()).data.visibility).toBe("private");
  expect(await (await request.get("/api/v1/references")).text()).not.toContain(title);
  await page.request.delete("/api/admin/v1/references/" + id);
});

test("private reading notes survive refresh and starting an article keeps the original card private", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  expect((await page.request.post("/api/admin/login", { data: { password } })).ok()).toBeTruthy();
  const url = "https://example.invalid/reader-" + Date.now();
  const seed = await page.request.post("/api/admin/v1/references", {
    data: { snapshot: { url, canonicalUrl: url, title: "读书笔记来源" }, category: "", tags: "" },
  });
  expect(seed.ok()).toBeTruthy();
  const id = (await seed.json()).data.id;
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  try {
    const content = Array.from({ length: 64 }, (_, i) => "示例段落 " + i + " 仅供本人阅读。").join("\n\n");
    db.prepare(
      "INSERT INTO article_reference_archives(canonical_url,url,title,reader_markdown,reader_text,content_hash,captured_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    ).run(url, url, "示例标题", content, content, "reader-fixture", new Date().toISOString(), new Date().toISOString());
    await page.goto("/admin/references/" + id + "/reader");
    await page.locator(".article-reference-reader-content p").first().selectText();
    await page.getByLabel("批注", { exact: true }).fill("稍后核对这段文字");
    await page.getByRole("button", { name: "保存批注" }).click();
    await expect(page.getByText("已保存划线")).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "划线与批注（1）" }).click();
    await expect(page.getByText("稍后核对这段文字")).toBeVisible();
    await page.getByRole("link", { name: "据此写作" }).click();
    await expect(page.getByPlaceholder("文章标题")).toHaveValue("读书笔记来源");
    const body = page.getByPlaceholder("# 开始写作…");
    expect(await body.inputValue()).not.toContain("稍后核对");
    await body.press("End");
    await body.press("Enter");
    await body.pressSequentially("Personal draft");
    await expect(page.getByText("已自动保存到服务器")).toBeVisible({ timeout: 9000 });
    expect(await (await request.get("/api/v1/references")).text()).not.toContain(url);
    expect(await (await request.get("/api/v1/posts")).text()).not.toContain("Personal draft");
  } finally {
    db.close();
    await page.request.delete("/api/admin/v1/references/" + id);
  }
});

test("maintenance checks five saved links per click and leaves blocked links intact", async ({ page }) => {
  expect((await page.request.post("/api/admin/login", { data: { password } })).ok()).toBeTruthy();
  const db = new Database(path.join(os.tmpdir(), "yezi-blog-playwright", "data", "blog.db"), { fileMustExist: true });
  const prefix = `http://127.0.0.1/check-${Date.now()}-`;
  try {
    // Both pages contain only blocked addresses. No live website is contacted.
    const add = db.prepare(
      "INSERT INTO reference_library(url,canonical_url,title,created_at,updated_at) VALUES(?,?,?,datetime('now'),datetime('now'))",
    );
    for (let i = 0; i < 10; i++) add.run(prefix + i, prefix + i, "离线样例" + i);
    await page.goto("/admin/maintenance");
    const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "原文链接" }) });
    await expect(section.getByRole("link")).toHaveCount(0);
    await section.getByRole("button", { name: "检查原文" }).click();
    await expect(section.getByText(/需核对（无法访问）/)).toHaveCount(5);
    await expect(section.getByText("离线样例9")).toBeVisible();
    await section.getByRole("button", { name: "检查下 5 条" }).click();
    await expect(section.getByText("离线样例0")).toBeVisible();
    await expect(section.getByText("离线样例9")).toHaveCount(0);
    expect(db.prepare("SELECT id FROM reference_library WHERE url LIKE ?").all(prefix + "%")).toHaveLength(10);
  } finally {
    db.prepare("DELETE FROM reference_library WHERE url LIKE ?").run(prefix + "%");
    db.close();
  }
});
