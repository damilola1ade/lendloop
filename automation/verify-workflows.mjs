import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const docker = (args, options = {}) => {
  try {
    return execFileSync("docker", args, {
      encoding: "utf8",
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      maxBuffer: 32 * 1024 * 1024,
      ...options,
    });
  } catch (error) {
    requireDiagnostics(String(error.stdout ?? "") + String(error.stderr ?? ""));
    throw new Error(
      "Isolated n8n command failed; see private initialization diagnostics.",
    );
  }
};
import { writeFileSync } from "node:fs";
function requireDiagnostics(text) {
  writeFileSync(
    new URL(".private/workflow-check-init.log", import.meta.url),
    text,
    { mode: 0o600 },
  );
}
const local = Object.fromEntries(
  (await readFile(new URL("../.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
const database = "lendloop_verify_" + suffix;
const container = "lendloop-n8n-verify-" + suffix;
const token = "isolated-test-token-with-more-than-32-characters";
const configFile = new URL(".private/verify.env", import.meta.url);
let scenario = "pages";
const attempts = new Map();
const summaries = [];
const server = createServer(async (req, res) => {
  if (req.headers["x-ll-signer-token"] !== token) {
    res.writeHead(401).end();
    return;
  }
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  const reply = (data, status = 200) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (req.url === "/operations/page") {
    const offset = Number(body.cursor ?? 0),
      total = scenario === "empty" ? 0 : 101;
    const refs = Array.from(
      { length: Math.min(50, total - offset) },
      (_, index) => ({ ref: "item" + String(offset + index).padStart(3, "0") }),
    );
    reply({
      v: 1,
      boardDate: "2026-12-31",
      items: refs,
      nextCursor: offset + 50 < total ? String(offset + 50) : null,
    });
    return;
  }
  if (req.url === "/operations/reminder") {
    attempts.set(body.ref, (attempts.get(body.ref) ?? 0) + 1);
    if (scenario === "failure" && body.ref === "item050") {
      reply({ error: "PERMANENT_TEST_FAILURE" }, 422);
      return;
    }
    reply({
      v: 1,
      ref: body.ref,
      result: body.ref === "item025" ? "skipped_returned" : "delivered",
      ...(body.ref === "item025" ? {} : { receipt: "receipt-" + body.ref }),
    });
    return;
  }
  if (req.url === "/operations/finish") {
    summaries.push(body);
    reply({ result: "recorded" });
    return;
  }
  if (req.url === "/operations/error") {
    reply({ result: "recorded" });
    return;
  }
  reply({ error: "NOT_FOUND" }, 404);
});
await new Promise((resolve) => server.listen(5889, "0.0.0.0", resolve));
async function execute(expectedFailure = false) {
  // Use async spawn so the host fixture server can serve the workflow's HTTP requests.
  const { spawn } = await import("node:child_process");
  const result = await new Promise((resolve) => {
    const child = spawn(
      "docker",
      [
        "exec",
        "-e",
        "N8N_RUNNERS_BROKER_PORT=5680",
        container,
        "n8n",
        "execute",
        "--id=LendLoopOverdueV1",
        "--rawOutput",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
  await writeFile(
    new URL(`.private/workflow-check-${scenario}.log`, import.meta.url),
    result.stdout + result.stderr,
    { mode: 0o600 },
  );
  if (expectedFailure && result.status === 0)
    throw new Error("A permanent item failure was not surfaced.");
  if (!expectedFailure && result.status !== 0)
    throw new Error("Isolated workflow failed; private diagnostics saved.");
}
try {
  docker([
    "exec",
    "lendloop-automation-postgres-1",
    "psql",
    "-U",
    "n8n",
    "-d",
    "n8n",
    "-c",
    `CREATE DATABASE ${database};`,
  ]);
  const values = {
    DB_TYPE: "postgresdb",
    DB_POSTGRESDB_HOST: "postgres",
    DB_POSTGRESDB_PORT: "5432",
    DB_POSTGRESDB_DATABASE: database,
    DB_POSTGRESDB_USER: "n8n",
    DB_POSTGRESDB_PASSWORD: local.POSTGRES_PASSWORD,
    N8N_ENCRYPTION_KEY: local.N8N_ENCRYPTION_KEY,
    N8N_DIAGNOSTICS_ENABLED: "false",
    N8N_VERSION_NOTIFICATIONS_ENABLED: "false",
    N8N_BLOCK_ENV_ACCESS_IN_NODE: "true",
    EXECUTIONS_DATA_SAVE_ON_SUCCESS: "none",
    EXECUTIONS_DATA_SAVE_ON_ERROR: "none",
    GENERIC_TIMEZONE: "UTC",
    TZ: "UTC",
  };
  await writeFile(
    configFile,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n") + "\n",
    { mode: 0o600 },
  );
  docker([
    "run",
    "-d",
    "--name",
    container,
    "--network",
    "lendloop-automation_default",
    "--env-file",
    configFile.pathname,
    "docker.n8n.io/n8nio/n8n:3.7.8",
  ]);
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (
        docker([
          "exec",
          container,
          "node",
          "-e",
          "fetch('http://127.0.0.1:5678/healthz/readiness').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))",
        ]) !== undefined
      ) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error("Isolated n8n startup timed out.");
  const creds = [
    {
      id: "LendLoopSignerV1",
      name: "LendLoop Private Signer",
      type: "httpHeaderAuth",
      data: { name: "X-LL-Signer-Token", value: token },
    },
    {
      id: "LendLoopWebhookV1",
      name: "LendLoop Private Webhook",
      type: "httpHeaderAuth",
      data: { name: "X-LL-Webhook-Token", value: token },
    },
  ];
  docker(
    [
      "exec",
      "-i",
      container,
      "node",
      "-e",
      "require('fs').writeFileSync('/tmp/credentials.json',require('fs').readFileSync(0),{mode:0o600})",
    ],
    { input: JSON.stringify(creds) },
  );
  docker([
    "exec",
    container,
    "n8n",
    "import:credentials",
    "--input=/tmp/credentials.json",
  ]);
  const workflows = [];
  for (const file of [
    "automation-error",
    "request-notification",
    "overdue-reminders",
  ]) {
    const workflow = JSON.parse(
      await readFile(
        new URL(`workflows/${file}.json`, import.meta.url),
        "utf8",
      ),
    );
    workflows.push(workflow);
  }
  docker(
    [
      "exec",
      "-i",
      container,
      "node",
      "-e",
      "require('fs').writeFileSync('/tmp/workflows.json',require('fs').readFileSync(0))",
    ],
    { input: JSON.stringify(workflows) },
  );
  docker([
    "exec",
    container,
    "n8n",
    "import:workflow",
    "--input=/tmp/workflows.json",
  ]);
  const imported = docker([
    "exec",
    "lendloop-automation-postgres-1",
    "psql",
    "-U",
    "n8n",
    "-d",
    database,
    "-Atc",
    "SELECT count(*) FROM workflow_entity;",
  ]).trim();
  if (imported !== "3") throw new Error("Clean workflow import failed.");
  // Only the callback destination and test retry delay change; workflow logic stays identical.
  for (const workflow of workflows)
    for (const node of workflow.nodes) {
      if (node.type === "n8n-nodes-base.httpRequest")
        node.parameters.url = node.parameters.url.replace(
          "http://signer:8787",
          "http://host.docker.internal:5889",
        );
      if (node.retryOnFail) node.waitBetweenTries = 10;
    }
  docker(
    [
      "exec",
      "-i",
      container,
      "node",
      "-e",
      "require('fs').writeFileSync('/tmp/workflows.json',require('fs').readFileSync(0))",
    ],
    { input: JSON.stringify(workflows) },
  );
  docker([
    "exec",
    container,
    "n8n",
    "import:workflow",
    "--input=/tmp/workflows.json",
  ]);
  await execute();
  const pages = summaries.at(-1);
  if (
    !pages ||
    pages.pages !== 3 ||
    pages.eligible !== 101 ||
    pages.delivered !== 100 ||
    pages.skipped !== 1 ||
    pages.failed !== 0
  )
    throw new Error("Multi-page or returned-item accounting failed.");
  scenario = "empty";
  await execute();
  const empty = summaries.at(-1);
  if (empty.pages !== 1 || empty.eligible !== 0)
    throw new Error("Empty run did not record a heartbeat.");
  scenario = "failure";
  attempts.clear();
  await execute(true);
  const failure = summaries.at(-1);
  if (
    failure.eligible !== 101 ||
    failure.failed !== 1 ||
    failure.delivered !== 99 ||
    failure.skipped !== 1 ||
    attempts.get("item050") !== 3
  )
    throw new Error("Failed-middle-item handling or bounded retries failed.");
  const report = {
    checkedAt: new Date().toISOString(),
    cleanImport: true,
    multiPage: {
      pages: pages.pages,
      eligible: pages.eligible,
      delivered: pages.delivered,
      skipped: pages.skipped,
    },
    emptyHeartbeat: true,
    failedMiddleItemContinued: true,
    permanentFailureSurfaced: true,
    boundedAttempts: attempts.get("item050"),
  };
  await writeFile(
    new URL(".private/workflow-isolated.json", import.meta.url),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report));
} finally {
  try {
    docker(["rm", "-f", "-v", container]);
  } catch {}
  try {
    docker([
      "exec",
      "lendloop-automation-postgres-1",
      "psql",
      "-U",
      "n8n",
      "-d",
      "n8n",
      "-c",
      `DROP DATABASE ${database} WITH (FORCE);`,
    ]);
  } catch {}
  await unlink(configFile).catch(() => {});
  await new Promise((resolve) => server.close(resolve));
}
