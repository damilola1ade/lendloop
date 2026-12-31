import env from "@next/env";
import { tunnelFetch } from "./tunnel-fetch.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
env.loadEnvConfig(process.cwd());
const target = process.env.CONVEX_DEPLOYMENT;
if (!target?.startsWith("dev:") || process.env.CONVEX_DEPLOY_KEY)
  throw new Error(
    "This connector is restricted to an explicitly selected development deployment.",
  );
const compose = [
  "compose",
  "--env-file",
  ".env.local",
  "-f",
  "automation/compose.yaml",
  "--profile",
  "tunnel",
];
execFileSync("docker", [...compose, "up", "-d", "tunnel"], { stdio: "pipe" });
let origin;
for (let attempt = 0; attempt < 60; attempt++) {
  const logs = execFileSync(
    "docker",
    [...compose, "logs", "--no-color", "--tail=100", "tunnel"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  origin = logs.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0];
  if (origin) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!origin)
  throw new Error("No HTTPS tunnel URL was assigned. See the tunnel logs.");
let ready = false;
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    const res = await tunnelFetch(origin + "/v1/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.json();
    if (res.status === 401 && data.error === "AUTHENTICATION_FAILED") {
      ready = true;
      break;
    }
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!ready)
  throw new Error(
    "The HTTPS verifier is not reachable yet; dispatch was not enabled.",
  );
for (const path of ["/", "/editor", "/healthz"]) {
  const res = await tunnelFetch(origin + path, {
    signal: AbortSignal.timeout(3000),
  });
  if (res.status !== 404)
    throw new Error(
      "A route outside the signed event endpoint was exposed; dispatch was not enabled.",
    );
}
const file = new URL("../.env.local", import.meta.url);
const text = await readFile(file, "utf8");
const line = `N8N_EVENTS_URL=${origin}/v1/events`;
await writeFile(
  file,
  /^N8N_EVENTS_URL=.*$/m.test(text)
    ? text.replace(/^N8N_EVENTS_URL=.*$/m, line)
    : text + line + "\n",
  { mode: 0o600 },
);
console.log(`target: ${target}; enabling the verified signed event endpoint.`);
execFileSync(process.execPath, ["automation/sync-convex-env.mjs", "--enable"], {
  stdio: "inherit",
});
console.log(
  `Development callback is connected at ${origin}/v1/events. Editor remains local.`,
);
