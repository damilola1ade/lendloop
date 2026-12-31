import { randomBytes } from "node:crypto";
import { writeFile, chmod, readFile, mkdir } from "node:fs/promises";

const path = new URL("../.env.local", import.meta.url);
const contents = "# Local development configuration. Keep private.\n";
try {
  await writeFile(path, contents, { flag: "wx", mode: 0o600 });
  console.log("Created private local n8n configuration. No keys were printed.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Keeping the existing local n8n configuration.");
}
await chmod(path, 0o600);
let existing = await readFile(path, "utf8");
if (!existing.endsWith("\n")) existing += "\n";
for (const name of [
  "POSTGRES_PASSWORD",
  "N8N_ENCRYPTION_KEY",
  "OUTBOUND_HMAC_KEY",
  "INBOUND_HMAC_KEY",
  "WEBHOOK_SHARED_TOKEN",
  "SIGNER_SHARED_TOKEN",
]) {
  if (!new RegExp(`^${name}=`, "m").test(existing))
    existing += `${name}=${randomBytes(32).toString("hex")}\n`;
}
for (const [name, value] of [
  ["OUTBOUND_KEY_ID", "local-outbound-v1"],
  ["INBOUND_KEY_ID", "local-inbound-v1"],
]) {
  if (!new RegExp(`^${name}=`, "m").test(existing))
    existing += `${name}=${value}\n`;
}
if (!/^CONVEX_SITE_URL=/m.test(existing)) {
  const env = await import("@next/env");
  env.default.loadEnvConfig(process.cwd());
  const host = new URL(process.env.NEXT_PUBLIC_CONVEX_URL).hostname;
  if (!/^[a-z0-9-]+\.convex\.cloud$/.test(host))
    throw new Error("Configure the Convex development URL first.");
  existing += `CONVEX_SITE_URL=https://${host.replace(".convex.cloud", ".convex.site")}\n`;
}
await writeFile(path, existing, { mode: 0o600 });
await mkdir(new URL(".private/", import.meta.url), {
  recursive: true,
  mode: 0o700,
});
console.log(
  "Adapter keys are configured privately; existing keys were preserved.",
);
