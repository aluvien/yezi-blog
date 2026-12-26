import { expect, test } from "@playwright/test";

test("手机分享登录后回填，只有确认保存才提交链接", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const marker = `capture-${Date.now()}`;
  const url = `https://example.invalid/${marker}?part=a+b&v=%2F`;
  const destination = `/admin/capture#url=${encodeURIComponent(url)}`;
  const requests: string[] = [];
  const writes: string[] = [];
  page.on("request", (request) => {
    const target = new URL(request.url());
    requests.push(target.pathname + target.search);
    if (request.postData()?.includes(marker)) writes.push(target.pathname);
  });

  await page.goto(destination);
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByText("登录后会回到快捷收藏", { exact: false })).toBeVisible();
  await page.getByLabel("管理员密码").fill("e2e-test-password");
  await page.getByRole("button", { name: "进入后台" }).click();
  const field = page.getByLabel("网页链接");
  await expect(field).toHaveValue(url);
  await expect(page).toHaveURL(/\/admin\/capture$/);
  expect(requests.some((value) => value.includes(marker))).toBe(false);
  expect(writes).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // 预置同一条虚构网址，点击保存只命中去重路径，不启动外部归档任务。
  const seed = await page.request.post("/api/admin/v1/references", {
    data: { snapshot: { url, canonicalUrl: url, title: marker }, category: "", tags: "" },
  });
  expect(seed.ok()).toBeTruthy();
  const id = (await seed.json()).data.id;
  try {
    await page.getByRole("button", { name: "保存到收藏" }).click();
    await expect(page.getByText("这个链接已收藏")).toBeVisible();
    await expect(page.getByRole("link", { name: "查看收藏" })).toHaveAttribute("href", `/admin/references?id=${id}`);
    expect(writes).toEqual(["/admin/capture"]);
    await expect(field).toHaveValue("");

    await field.fill("https://github.com/example/repo/tree/main?shared=1");
    const repository = page.getByRole("button", { name: "加入 GitHub 仓库" });
    await expect(repository).toBeVisible();
    page.once("dialog", (dialog) => dialog.dismiss());
    await repository.click();
    await expect(field).toHaveValue("https://github.com/example/repo/tree/main?shared=1");
    await page.getByRole("button", { name: "清空链接" }).click();
    await expect(repository).toHaveCount(0);
    await page.getByText("在 iPhone 分享菜单中添加快捷收藏").click();
    await expect(page.locator("code").filter({ hasText: "/admin/capture#url=" })).toBeVisible();
  } finally {
    expect((await page.request.delete(`/api/admin/v1/references/${id}`)).ok()).toBeTruthy();
  }
});
