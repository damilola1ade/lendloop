import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { build } from "esbuild";

// Render the real shell/bell/primitives with isolated hook fixtures. This route
// exists only in Playwright interception, never in the application or backend.
let bundle: string;
let styles: string;
test.beforeAll(async ({ request }) => {
  const response = await request.get("/");
  const html = await response.text();
  styles = [...html.matchAll(/href="([^"]+\.css[^\"]*)"/g)]
    .map((match) => `<link rel="stylesheet" href="${match[1]}">`)
    .join("");
  const result = await build({
    stdin: {
      contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { Shell } from './src/components/shell';
      createRoot(document.getElementById('root')).render(
        <Shell page="browse" member={{id:'fixture-user',alias:'Sam',avatar:0,role:'user',trusted:false}} signIn={()=>{}}>
          <main id="main" className="frame workspace"><h1>Browse tools</h1><p>Isolated notification UI fixture</p></main>
        </Shell>
      );`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "isolated-ui-hooks",
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(convex\/react|next\/navigation|next\/link|next\/image)$/,
            },
            (args) => ({ path: args.path, namespace: "ui-fixture" }),
          );
          builder.onLoad({ filter: /.*/, namespace: "ui-fixture" }, (args) => ({
            loader: "jsx",
            resolveDir: process.cwd(),
            contents:
              args.path === "convex/react"
                ? `
          import { useState, useSyncExternalStore } from 'react';
          import { getFunctionName } from 'convex/server';
          const params = new URLSearchParams(location.search);
          let rows = Array.from({length: params.has('empty') ? 0 : params.has('many') ? 125 : 15}, (_,i)=>({
            id:'fixture-'+i, title:i===0?'New borrow request':'Request approved',
            tool:i===1?'A'.repeat(80):'Cordless drill '+(i+1), at:1801454400000-i*60000,
            href:i===0?'/incoming?loan=fixture-loan':'/requests?loan=fixture-loan', read:false
          }));
          const subscribe = callback => { window.addEventListener('fixture-change',callback); return ()=>window.removeEventListener('fixture-change',callback); };
          function useRows(){return useSyncExternalStore(subscribe,()=>rows);}
          export function useQuery(){return Math.min(100,useRows().filter(n=>!n.read).length);}
          export function usePaginatedQuery(_ref,args){const rows=useRows();const [limit,setLimit]=useState(10);return {results:args==='skip'?[]:rows.slice(0,limit),status:args==='skip'?'LoadingFirstPage':limit<rows.length?'CanLoadMore':'Exhausted',loadMore:n=>setLimit(v=>v+n)};}
          export function useMutation(ref){return async args=>{
            if(params.has('fail')) throw Error('Isolated failure');
            rows=rows.map(n=>getFunctionName(ref).endsWith(':markAllRead')||n.id===args.id?{...n,read:true}:n);
            window.dispatchEvent(new Event('fixture-change'));
          };}`
                : args.path === "next/navigation"
                  ? `export function useRouter(){return {push:href=>history.pushState(null,'',href)};}`
                  : `import React from 'react'; export default function Element({children,unoptimized,fill,priority,...props}){return React.createElement('${args.path === "next/image" ? "img" : "a"}',props,children);}`,
          }));
        },
      },
    ],
  });
  bundle = result.outputFiles[0].text;
});

test.beforeEach(async ({ page }) => {
  await page.route("**/__notification-fixture*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Notification UI fixture</title>${styles}</head><body><div id="root"></div><script src="/__notification-bundle.js"></script></body></html>`,
    }),
  );
  await page.route("**/__notification-bundle.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: bundle }),
  );
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`bell menu fits and supports keyboard navigation at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1024 });
    await page.goto("/__notification-fixture");
    const bell = page.getByRole("button", { name: "Notifications, 15 unread" });
    await expect(bell).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await bell.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "Notifications" });
    await expect(menu).toBeVisible();
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      width < 500 ? 844 : 1024,
    );
    await page.screenshot({
      path: info.outputPath(`notification-bell-${width}.png`),
    });
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(bell).toBeFocused();
  });
}

test("loads older notifications, marks all read, and opens the exact request", async ({
  page,
}) => {
  await page.goto("/__notification-fixture");
  await page.getByRole("button", { name: "Notifications, 15 unread" }).click();
  await expect(page.locator(".notification-item")).toHaveCount(10);
  await page
    .getByRole("menuitem", { name: "Load older notifications" })
    .click();
  await expect(page.locator(".notification-item")).toHaveCount(15);
  await page
    .getByRole("menuitem", { name: "Mark all read", exact: true })
    .click();
  await expect(page.locator(".notification-count")).toHaveCount(0);
  await expect(
    page.locator('.notification-item[data-unread="true"]'),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: /New borrow request/ }).click();
  await expect(page).toHaveURL(/\/incoming\?loan=fixture-loan$/);
  await expect(page.getByRole("menu", { name: "Notifications" })).toHaveCount(
    0,
  );
});

test("shows an empty state and caps the unread badge accurately", async ({
  page,
}) => {
  await page.goto("/__notification-fixture?empty=1");
  await page
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  await expect(
    page.getByText("You’re all caught up. New updates will appear here."),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Mark all read" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.goto("/__notification-fixture?many=1");
  await expect(
    page.getByRole("button", { name: "Notifications, 99+ unread" }),
  ).toBeVisible();
  await expect(page.locator(".notification-count")).toHaveText("99+");
});

test("preserves unread state and shows a retryable read error", async ({
  page,
}) => {
  await page.goto("/__notification-fixture?fail=1");
  await page.getByRole("button", { name: "Notifications, 15 unread" }).click();
  await page
    .getByRole("menuitem", { name: "Mark all read", exact: true })
    .click();
  await expect(page.getByRole("alert")).toHaveText(
    "Couldn’t update notifications. Please try again.",
  );
  await expect(
    page.getByRole("button", { name: "Notifications, 15 unread" }),
  ).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Mark all read", exact: true }),
  ).not.toHaveAttribute("aria-disabled", "true");
});
