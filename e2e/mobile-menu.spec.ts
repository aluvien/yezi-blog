import { expect, test } from "@playwright/test";

test("classic mobile navigation remains visible and updates the active section", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-layout-theme", "classic");
  const navigation = page.locator(".sidebar-public-nav");
  await expect(navigation).toBeVisible();
  await expect(navigation.getByRole("link")).toHaveCount(5);
  const lastLink = navigation.getByRole("link").last();
  const destination = await lastLink.getAttribute("href");
  await lastLink.click();
  await expect(page).toHaveURL(new RegExp(`${destination}$`));
  await expect(navigation.getByRole("link").last()).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a slow return home can be interrupted without replacing the shared player", async ({ page }) => {
  let release!: () => void;
  const holdHome = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === "/", async route => {
    if (route.request().headers().rsc === "1") await holdHome;
    await route.continue();
  });

  await page.goto("/about");
  const player = await page.locator(".global-player-panel").elementHandle();
  const loading = page.getByRole("status", { name: "页面加载中" });
  try {
    await page.locator('a.sidebar__title[href="/"]').click({ noWaitAfter: true });
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await page.locator('.sidebar-public-nav a[href="/archives"]').click();
    await expect(page.getByRole("heading", { name: "归档", exact: true })).toBeVisible();
    await expect(loading).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page).toHaveURL(/\/archives$/);
  expect(await player.evaluate(el => el.isConnected)).toBe(true);
});
