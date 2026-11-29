import { test, expect } from "@playwright/test";

test("all primary routes fit desktop and mobile viewports", async ({
  page,
}) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "/",
      "/posts/build-a-space/",
      "/posts/math-and-code/",
      "/posts/slow-notes/",
      "/posts/curve-lab/",
    ]) {
      await page.goto(route);
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
    }
  }
});

test("search, mode toggle, lightbox and keyboard navigation", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".oa-card-title").first()).toBeVisible();

  await page.locator("#oa-search-open").click();
  const modal = page.locator("#oa-search-modal");
  await expect(modal).toHaveAttribute("data-open", "true");
  await page.locator("#oa-search-input").fill("公式");
  await expect(page.locator(".oa-search-item").first()).toContainText("公式");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveAttribute("data-open", "false");

  await page.locator("#studio-theme-mode").click();
  const mode = await page.evaluate(() => localStorage.getItem("mode"));
  await page.reload();
  expect(
    await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    ),
  ).toBe(mode === "dark");

  await page.goto("/posts/slow-notes/");
  const img = page.locator("#article-body img").first();
  await img.click();
  await expect(page.locator("#oa-lightbox")).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#oa-lightbox")).toHaveAttribute(
    "data-open",
    "false",
  );
});

test("readable without javascript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4321/posts/math-and-code/");
  await expect(page.locator(".katex").first()).toBeVisible();
  await expect(page.locator("#article-body")).toContainText("用代码验证");
  await context.close();
});

test("OpenAI Sans fonts apply without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4321/posts/math-and-code/");
  await expect(page.getByRole("button", { name: "字体设置" })).toHaveCount(0);
  expect(
    await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).fontFamily),
  ).toContain("OpenAI Sans");
  expect(
    await page.locator("h1").evaluate((el) => getComputedStyle(el).fontFamily),
  ).toContain("OpenAI Sans");
  expect(
    await page
      .locator(".oa-prose pre code")
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily),
  ).toContain("Anthropic Mono");
  expect(
    await page
      .locator(".katex")
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily),
  ).not.toContain("Anthropic");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await context.close();
});

test("PingFang is available on Base pages without loading by default", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("/projects/");
  await page.evaluate(() => document.fonts.ready);
  expect(requests.some((url) => /PingFang-|OPPOSans4/.test(url))).toBeFalsy();
  await page.evaluate(() =>
    document.documentElement.style.setProperty(
      "--reader-body",
      '"Blog PingFang SC", sans-serif',
    ),
  );
  expect(
    await page.evaluate(async () => {
      await document.fonts.load('400 16px "Blog PingFang SC"', "中文阅读");
      return document.fonts.check('400 16px "Blog PingFang SC"', "中文阅读");
    }),
  ).toBeTruthy();
});

test("MiSans and OPPO subsets render Chinese and Latin on Base pages", async ({
  page,
}) => {
  await page.goto("/projects/");
  await expect(page.getByText("SELECTED WORK", { exact: true })).toHaveCount(0);
  await page.evaluate(() =>
    document.documentElement.style.setProperty(
      "--reader-body",
      '"Blog MiSans", sans-serif',
    ),
  );
  expect(
    await page.evaluate(async () => {
      await document.fonts.load('400 16px "Blog MiSans"', "中文阅读 Hello 123");
      return document.fonts.check(
        '400 16px "Blog MiSans"',
        "中文阅读 Hello 123",
      );
    }),
  ).toBeTruthy();
  await page.evaluate(() =>
    document.documentElement.style.setProperty(
      "--reader-body",
      '"Blog OPPO Sans", sans-serif',
    ),
  );
  expect(
    await page.evaluate(async () => {
      await document.fonts.load(
        '500 16px "Blog OPPO Sans"',
        "中文阅读 Hello 123",
      );
      return document.fonts.check(
        '500 16px "Blog OPPO Sans"',
        "中文阅读 Hello 123",
      );
    }),
  ).toBeTruthy();
});

test("TSX articles are searchable, static and interactive", async ({
  page,
  browser,
}) => {
  await page.goto("/posts/curve-lab/");
  const range = page.getByLabel("频率", { exact: true });
  await expect(range).toBeVisible();
  await range.fill("3");
  await expect(page.locator("output")).toContainText("3.0");
  await page.getByRole("button", { name: "重置参数" }).click();
  await expect(range).toHaveValue("2");

  await page.locator("#oa-search-open").click();
  await page.locator("#oa-search-input").fill("波形");
  await expect(page.locator(".oa-search-item").first()).toContainText("曲线");

  const context = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await context.newPage();
  await staticPage.goto("http://127.0.0.1:4321/posts/curve-lab/");
  await expect(staticPage.locator("#article-body")).toContainText(
    "从图像理解参数",
  );
  await expect(staticPage.locator("svg").first()).toBeVisible();
  await context.close();
});

test("article TOC, metadata and TSX code copy work cleanly", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as any).__copied = text;
        },
      },
    }),
  );

  await page.goto("/posts/math-and-code/");
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute(
    "content",
    "article",
  );
  const data = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ||
      "{}",
  );
  expect(data["@type"]).toBe("BlogPosting");
  expect(data.headline).toContain("公式");
  const links = page.locator('.oa-desktop-toc-inner a[data-toc-link]');
  await expect(links.first()).toBeVisible();

  await page.goto("/posts/curve-lab/");
  const copy = page.locator("#article-body .copy-code");
  await expect(copy).toHaveCount(1);
  await expect(copy).toBeEnabled();
  await page.getByLabel("频率", { exact: true }).fill("3");
  await copy.click();
  await expect(copy).toHaveText("已复制");
  expect(await page.evaluate(() => (window as any).__copied)).toBe(
    "y = 60 * Math.sin(x * 2 * Math.PI * 3)",
  );
  expect(errors).toEqual([]);
});
