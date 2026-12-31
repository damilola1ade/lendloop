import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const children = new Set();
const grouped = process.platform !== "win32";
let stopping = false;

function signal(child, name) {
  try {
    if (grouped) process.kill(-child.pid, name);
    else child.kill(name);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) signal(child, "SIGTERM");
  setTimeout(() => {
    for (const child of children) signal(child, "SIGKILL");
  }, 5000).unref();
}

process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));

function run(script, server = false) {
  return new Promise((resolve) => {
    const frontend = script === "dev:frontend";
    const child = spawn(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["run", script, ...(frontend ? ["--", "--port", "3000"] : [])],
      {
        cwd: fileURLToPath(new URL(".", import.meta.url)),
        stdio: frontend ? ["inherit", "pipe", "inherit"] : "inherit",
        detached: grouped,
      },
    );
    children.add(child);
    if (frontend) {
      let output = "";
      let announced = false;
      child.stdout.on("data", (chunk) => {
        process.stdout.write(chunk);
        output = (output + chunk.toString()).slice(-1024);
        if (!announced && !stopping && output.includes("Ready in")) {
          announced = true;
          console.log("\nFrontend: http://localhost:3000");
          console.log("n8n dashboard: http://localhost:5678\n");
        }
      });
    }
    child.once("error", (error) => {
      children.delete(child);
      console.error(`Could not start ${script}: ${error.message}`);
      stop(1);
      resolve(false);
    });
    child.once("exit", (code) => {
      children.delete(child);
      if (!stopping && (server || code !== 0)) {
        console.error(`${script} stopped; shutting down development servers.`);
        stop(code || 1);
      }
      resolve(code === 0);
    });
  });
}

console.log("Starting Docker services. Docker Desktop must be running.");
if ((await run("automation:up")) && !stopping) {
  console.log(
    "Connecting n8n automation to the development Convex deployment.",
  );
  if ((await run("automation:connect")) && !stopping) {
    console.log("Starting Convex and Next.js. Press Ctrl+C to stop both.");
    console.log(
      "Docker services stay running; stop them with npm run automation:down.",
    );
    await Promise.all([run("dev:convex", true), run("dev:frontend", true)]);
  }
}
