import { test, expect } from "@playwright/test";

test("CSP uses a fresh nonce for each document and restricts embedding", async ({
  request,
}) => {
  const responses = await Promise.all([request.get("/"), request.get("/")]);
  const nonces: string[] = [];
  for (const response of responses) {
    expect(response.ok()).toBe(true);
    const policy = response.headers()["content-security-policy"];
    expect(policy).toContain("'strict-dynamic'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    if (process.env.PLAYWRIGHT_PRODUCTION)
      expect(policy).not.toContain("'unsafe-eval'");
    const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    nonces.push(nonce!);
    const html = await response.text();
    const scripts = [...html.matchAll(/<script\b([^>]*)>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts)
      expect(script[1]).toContain(`nonce="${nonce}"`);
  }
  expect(nonces[0]).not.toBe(nonces[1]);
});

test("CSP blocks scripts without a nonce while the catalog remains interactive", async ({
  page,
  context,
  baseURL,
}) => {
  if (!process.env.PLAYWRIGHT_PRODUCTION) {
    // Intercepted documents need permission to reach Next.js's localhost HMR socket.
    await context.grantPermissions(["local-network-access"], {
      origin: baseURL,
    });
  }
  await page.route("**/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(
        "</body>",
        '<script>document.documentElement.dataset.untrustedScript = "ran"</script></body>',
      ),
    });
  });
  await page.goto("/");
  await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
  await expect(page.locator('.catalog [role="status"]')).toHaveText(
    /\d+ tools found/,
  );
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-untrusted-script",
  );
});
