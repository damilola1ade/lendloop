import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.describe("authenticated live application", () => {
  test.use({ storageState: process.env.CLERK_TEST_STORAGE_STATE });
  test.skip(
    !process.env.CLERK_TEST_STORAGE_STATE,
    "Requires a genuine Clerk session for an isolated development account; see README.",
  );

  test("publishes, edits, reloads and removes a real listing", async ({
    page,
  }) => {
    const name = `Review hammer ${Date.now()}`;
    await page.goto("/listings/new?from=listings");
    await page.getByRole("button", { name: "Publish listing" }).click();
    await expect(page.getByLabel("Tool name")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await page.getByLabel("Tool name").fill(name);
    await page.getByLabel("Category", { exact: true }).click();
    await page.getByRole("option", { name: "Hand tools", exact: true }).click();
    await page.getByLabel("Condition", { exact: true }).click();
    await page.getByRole("option", { name: "Good", exact: true }).click();
    await page
      .getByLabel(/^Description/)
      .fill("A hammer with a comfortable handle for browser testing.");
    await page.getByRole("button", { name: "Publish listing" }).click();
    await expect(page).toHaveURL(/\/listings$/);
    const row = page.locator(".inventory-row").filter({ hasText: name });
    await expect(row).toBeVisible();
    await page.reload();
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: "Edit", exact: true }).click();
    await page.getByLabel("Tool name").fill(name + " updated");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(row).toContainText(name + " updated");
    await row.getByRole("button", { name: /Remove/ }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove listing", exact: true })
      .click();
    await expect(row).toHaveCount(0);
  });

  test("member pages are accessible and account menu signs out", async ({
    page,
  }) => {
    await page.goto("/browse");
    await expect(
      page.getByRole("button", { name: "Account menu" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Browse tools" }),
    ).toBeVisible();
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(result.violations).toEqual([]);
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Manage account" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Reset preview data" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/incoming");
    await expect(page).toHaveURL(/\/sign-in\?/);
  });

  test("ordinary accounts cannot open administration", async ({ page }) => {
    await page.goto("/browse");
    await expect(
      page.getByRole("button", { name: "Account menu" }),
    ).toBeVisible();
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
  });
});

test.describe("administrator live application", () => {
  test.use({ storageState: process.env.CLERK_ADMIN_STORAGE_STATE });
  test.skip(
    !process.env.CLERK_ADMIN_STORAGE_STATE,
    "Requires a genuine Clerk session whose Convex profile has administrator privileges.",
  );
  test("opens administrator views using the database role", async ({
    page,
  }) => {
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Administration" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Lenders", exact: true }).click();
    await expect(page.locator(".lenders")).toBeVisible();
    await page.getByRole("tab", { name: "Users", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "User roles" }),
    ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: /^Role for/ }).first(),
    ).toBeVisible();
  });
});
