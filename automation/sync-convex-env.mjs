import env from "@next/env";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
env.loadEnvConfig(process.cwd());
const target = process.env.CONVEX_DEPLOYMENT;
if (!target?.startsWith("dev:") || process.env.CONVEX_DEPLOY_KEY)
  throw new Error(
    "This helper only configures a selected development deployment without a deploy key.",
  );
const local = Object.fromEntries(
  (await readFile(new URL("../.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const names = [
  "OUTBOUND_KEY_ID",
  "OUTBOUND_HMAC_KEY",
  "INBOUND_KEY_ID",
  "INBOUND_HMAC_KEY",
];
if (process.argv.includes("--enable")) {
  if (!/^https:\/\/[a-z0-9.-]+\/v1\/events$/.test(local.N8N_EVENTS_URL ?? ""))
    throw new Error(
      "Configure the verified HTTPS event URL before enabling dispatch.",
    );
  names.push("N8N_EVENTS_URL", "AUTOMATION_ENABLED");
  local.AUTOMATION_ENABLED = "true";
}
const file = new URL(".private/convex.env", import.meta.url);
await writeFile(
  file,
  names
    .map((name) => {
      if (!local[name] || /[\r\n]/.test(local[name]))
        throw new Error(`Missing ${name}.`);
      return `${name}=${local[name]}`;
    })
    .join("\n") + "\n",
  { mode: 0o600 },
);
try {
  const command = [
    "convex",
    "env",
    "set",
    "--deployment",
    target.slice(4),
    "--from-file",
    file.pathname,
  ];
  // Check signing keys without force, so a mismatched local configuration never rotates them silently.
  if (process.argv.includes("--enable")) {
    await writeFile(
      file,
      names
        .slice(0, 4)
        .map((name) => `${name}=${local[name]}`)
        .join("\n") + "\n",
      { mode: 0o600 },
    );
    execFileSync("npx", command, { stdio: "pipe" });
    await writeFile(
      file,
      ["N8N_EVENTS_URL", "AUTOMATION_ENABLED"]
        .map((name) => `${name}=${local[name]}`)
        .join("\n") + "\n",
      { mode: 0o600 },
    );
    execFileSync("npx", [...command, "--force"], { stdio: "pipe" });
  } else execFileSync("npx", command, { stdio: "pipe" });
} catch {
  throw new Error(
    "Convex configuration was not applied. Check the selected dev deployment and existing variable names; no secret values were printed.",
  );
} finally {
  await unlink(file);
}
console.log(
  `Configured ${names.join(", ")} on ${target}; no values were printed.`,
);
