import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { sign } from "./adapter/transport.mjs";
import env from "@next/env";
env.loadEnvConfig(process.cwd());
const deployment = process.env.CONVEX_DEPLOYMENT;
if (!/^dev:[a-z0-9-]+$/.test(deployment ?? "") || process.env.CONVEX_DEPLOY_KEY)
  throw new Error(
    "Select a development deployment without a deploy key before running live checks.",
  );
console.log(`target: ${deployment}; checking live development notifications.`);
const config = Object.fromEntries(
  (await readFile(new URL("../.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
function rows(table) {
  return JSON.parse(
    execFileSync(
      "npx",
      [
        "convex",
        "data",
        table,
        "--deployment",
        deployment.slice(4),
        "--limit",
        "100",
        "--format",
        "json",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
}
const all = rows("outbox");
const created = all.find((event) => event.kind === "request.created");
const approved = all.find(
  (event) =>
    event.kind === "request.approved" &&
    (!created || event.loanId === created.loanId),
);
const events = [created, approved].filter(Boolean);
if (!events.length)
  throw new Error(
    "Create a request through two real development accounts before running this integration check.",
  );
const report = [];
for (const event of events) {
  let receipt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const body = new TextEncoder().encode(
      JSON.stringify({ v: 1, eventId: event._id, kind: event.kind }),
    );
    const headers = await sign(
      "/v1/events",
      body,
      config.OUTBOUND_KEY_ID,
      config.OUTBOUND_HMAC_KEY,
    );
    const response = await fetch("http://localhost:8787/v1/events", {
      method: "POST",
      body,
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok)
      throw new Error(
        `Notification workflow returned HTTP ${response.status}: ${JSON.stringify(await response.json())}`,
      );
    const result = await response.json();
    if (receipt && receipt !== result.receipt)
      throw new Error("Business retry changed the delivery receipt.");
    receipt = result.receipt;
  }
  const deliveries = rows("deliveries").filter(
    (item) => item.key === `event:${event._id}`,
  );
  if (
    deliveries.length !== 1 ||
    deliveries[0].recipientId !== event.recipientId
  )
    throw new Error("Notification delivery scope or deduplication failed.");
  report.push({
    kind: event.kind,
    stableReceipt: true,
    correctRecipient: true,
    deliveries: deliveries.length,
  });
}
await writeFile(
  new URL(".private/automation-live.json", import.meta.url),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      deployment,
      notifications: report,
    },
    null,
    2,
  ) + "\n",
);
console.log(JSON.stringify({ notifications: report }));
