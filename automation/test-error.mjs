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
console.log(
  `target: ${deployment}; checking development workflow error handling.`,
);
const config = Object.fromEntries(
  (await readFile(new URL("../.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const rows = (table) =>
  JSON.parse(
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
const event = rows("outbox").find((item) => item.kind === "request.created");
if (!event)
  throw new Error("Create a real development request before this check.");
const before = new Set(rows("operations").map((item) => item._id));
// Deliberately mismatch the type of a real opaque event. Convex must refuse delivery.
const body = new TextEncoder().encode(
  JSON.stringify({ v: 1, eventId: event._id, kind: "request.approved" }),
);
const headers = await sign(
  "/v1/events",
  body,
  config.OUTBOUND_KEY_ID,
  config.OUTBOUND_HMAC_KEY,
);
const result = await fetch("http://localhost:8787/v1/events", {
  method: "POST",
  body,
  headers,
  signal: AbortSignal.timeout(12000),
});
if (result.ok)
  throw new Error("A mismatched template was incorrectly accepted.");
let recorded = false;
for (let attempt = 0; attempt < 12; attempt++) {
  const errors = rows("operations");
  recorded = errors.some(
    (item) =>
      !before.has(item._id) &&
      item.code === "WORKFLOW_FAILED" &&
      item.operation === "notification" &&
      typeof item.execution === "string",
  );
  if (recorded) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!recorded)
  throw new Error(
    "The production failure did not produce a safe operation log.",
  );
await writeFile(
  new URL(".private/automation-error-live.json", import.meta.url),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      mismatchedTemplateRejected: true,
      errorWorkflowRecorded: true,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  "Intentional failure was rejected and recorded by the production error workflow.",
);
