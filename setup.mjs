import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

const root = fileURLToPath(new URL(".", import.meta.url));
nextEnv.loadEnvConfig(root);

if (
  (process.env.CI && process.env.CI !== "false") ||
  process.env.NODE_ENV === "production" ||
  process.env.CONVEX_DEPLOY_KEY
) {
  console.log("Skipping local development setup in a build environment.");
} else {
  const deployment = process.env.CONVEX_DEPLOYMENT;
  if (deployment && !/^(dev|local):/.test(deployment)) {
    throw new Error("Local setup requires a development Convex deployment.");
  }
  console.log(
    deployment
      ? `Convex setup target: ${deployment} (development).`
      : "Convex setup target: development. Select your project when prompted.",
  );
  for (const args of [
    ["node_modules/convex/bin/main.js", "dev", "--once"],
    ["automation/setup.mjs"],
    ["automation/build.mjs"],
  ]) {
    execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  }
  console.log(
    "Local setup complete. Start Docker Desktop, then run npm run dev.",
  );
}
