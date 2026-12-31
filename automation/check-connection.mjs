import env from "@next/env";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
env.loadEnvConfig(process.cwd());
const deployment = process.env.CONVEX_DEPLOYMENT;
if (!deployment?.startsWith("dev:") || process.env.CONVEX_DEPLOY_KEY)
  throw new Error(
    "Select the development deployment before checking this local integration.",
  );
console.log(
  `target: ${deployment}; checking the signed cloud-to-local round trip.`,
);
const result = JSON.parse(
  execFileSync(
    "npx",
    [
      "convex",
      "run",
      "--deployment",
      deployment.slice(4),
      "automation:checkConnection",
      "{}",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ),
);
if (!result.connected)
  throw new Error(
    "Connection failed; check Docker, the public verifier URL and signing configuration.",
  );
await writeFile(
  new URL(".private/automation-connection.json", import.meta.url),
  JSON.stringify(
    { checkedAt: new Date().toISOString(), deployment, connected: true },
    null,
    2,
  ) + "\n",
);
console.log(
  "Convex → signed verifier → n8n → private signer → Convex receipt: connected.",
);
