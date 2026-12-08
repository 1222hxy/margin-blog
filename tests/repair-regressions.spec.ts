import { test, expect } from "@playwright/test";

for (const recovery of ["retry button", "reopen"] as const) {
  test(`search recovers from a temporary index failure via ${recovery}`, async ({ page }) => {
    let requests = 0;
    await page.route("**/search.json", async (route) => {
      requests += 1;
      if (requests === 1) {
        await route.fulfill({ status: 503, body: "Temporarily unavailable" });
      } else {
        await route.continue();
      }
    });
    await page.goto("/");
    await page.locator("#oa-search-open").click();
    const modal = page.locator("#oa-search-modal");
    await expect(modal).toContainText("搜索暂时无法加载，请重试。");
    expect(requests).toBe(1);

    if (recovery === "retry button") {
      await modal.locator("[data-search-retry]").click();
    } else {
      await page.keyboard.press("Escape");
      await expect(modal).toHaveAttribute("data-open", "false");
      await page.locator("#oa-search-open").click();
    }
    await expect.poll(() => requests).toBe(2);
    await expect(modal.locator(".oa-search-item").first()).toBeVisible();
    await expect(modal.locator("[data-search-retry]")).toHaveCount(0);
    await page.locator("#oa-search-input").fill("公式");
    await expect(modal.locator(".oa-search-item").first()).toContainText("公式");
    // A successful index stays cached while the query changes.
    expect(requests).toBe(2);
  });
}

test("search keeps keyboard focus inside the modal and restores its opener", async ({ page }) => {
  await page.goto("/");
  const opener = page.locator("#oa-search-open");
  await opener.click();
  const modal = page.locator("#oa-search-modal");
  await expect(page.locator("#oa-search-input")).toBeFocused();
  await expect(modal.locator(".oa-search-item").first()).toBeVisible();

  // Cover both boundary directions, not just Escape support.
  for (const key of ["Shift+Tab", "Tab"]) {
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press(key);
      expect(
        await modal.evaluate((el) => el.contains(document.activeElement)),
        `focus escaped the modal after ${key} #${i + 1}`,
      ).toBeTruthy();
    }
  }
  await page.keyboard.press("Escape");
  await expect(modal).toHaveAttribute("data-open", "false");
  await expect(opener).toBeFocused();
});

test("the Markdown Mermaid example renders a diagram in the current article template", async ({ page }) => {
  await page.goto("/posts/math-and-code/");
  const diagram = page.locator("#article-body .mermaid-diagram").first();
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram.locator("svg")).toBeVisible({ timeout: 30_000 });
});
