import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("public board leads to the real Clerk sign-in form", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Borrow a tool. Lend a hand." }),
  ).toBeVisible();
  await expect(page.locator(".catalog")).toBeVisible();
  await page.getByRole("button", { name: "Sign in to lend or borrow" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.locator(".cl-signIn-root form")).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole("button", { name: "Continue preview" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("clerk-sign-in.png"),
    fullPage: true,
  });
});

test("Clerk registration is available", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.locator(".cl-signUp-root form")).toBeVisible({
    timeout: 30000,
  });
});

for (const route of [
  "/browse",
  "/browse/1",
  "/listings",
  "/listings/new?from=listings",
  "/listings/6/edit",
  "/requests",
  "/incoming",
  "/admin?tab=Lenders",
]) {
  test(`signed-out visitors cannot open ${route}`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/sign-in\?/);
    const redirect = new URL(page.url()).searchParams.get("redirect_url");
    expect(redirect).toBe(
      new URL(
        route,
        "http://localhost:" + (process.env.PLAYWRIGHT_PORT ?? "3000"),
      ).href,
    );
    await expect(
      page.locator(".member-card, .inventory-row, .request-row, .lenders"),
    ).toHaveCount(0);
  });
}

test("forged local preview data does not grant an authenticated session", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem(
      "lendloop.frontend.v1",
      JSON.stringify({ role: "admin" }),
    );
  });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/sign-in\?/);
});

for (const width of [360, 1440]) {
  test(`public board accessibility and layout at ${width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator('.catalog [role="status"]')).toHaveText(
      /\d+ tools found/,
      { timeout: 20000 },
    );
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(result.violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("public-board.png"),
      fullPage: true,
    });
  });
}
