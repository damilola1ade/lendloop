import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const env = Object.fromEntries(
  (await readFile(new URL("../.env.local", import.meta.url), "utf8"))
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);
const published = execFileSync(
  "docker",
  [
    "exec",
    "lendloop-automation-postgres-1",
    "psql",
    "-U",
    "n8n",
    "-d",
    "n8n",
    "-Atc",
    "SELECT count(*) FROM workflow_entity WHERE active=true AND id IN ('LendLoopErrorV1','LendLoopNotifyV1','LendLoopOverdueV1');",
  ],
  { encoding: "utf8" },
).trim();
if (published !== "0")
  throw new Error(
    "The LendLoop workflows are already published. Disable dispatch and unpublish them before importing replacement drafts.",
  );
const credentials = [
  {
    id: "LendLoopWebhookV1",
    name: "LendLoop Private Webhook",
    type: "httpHeaderAuth",
    data: { name: "X-LL-Webhook-Token", value: env.WEBHOOK_SHARED_TOKEN },
  },
  {
    id: "LendLoopSignerV1",
    name: "LendLoop Private Signer",
    type: "httpHeaderAuth",
    data: { name: "X-LL-Signer-Token", value: env.SIGNER_SHARED_TOKEN },
  },
];
if (credentials.some((credential) => !credential.data.value))
  throw new Error("Run automation:setup first.");
const container = "lendloop-automation-n8n-1";
const project = execFileSync(
  "docker",
  [
    "exec",
    "lendloop-automation-postgres-1",
    "psql",
    "-U",
    "n8n",
    "-d",
    "n8n",
    "-Atc",
    `SELECT p.id FROM project p JOIN project_relation r ON r."projectId"=p.id JOIN "user" u ON u.id=r."userId" WHERE p.type='personal' AND u."roleSlug"='global:owner' AND u.email IS NOT NULL AND u.email <> '';`,
  ],
  { encoding: "utf8" },
).trim();
if (!project || project.includes("\n"))
  throw new Error("Create one local owner account in the n8n editor first.");
execFileSync("docker", [
  "exec",
  "-u",
  "0",
  container,
  "rm",
  "-f",
  "/tmp/lendloop-credentials.json",
]);
execFileSync(
  "docker",
  [
    "exec",
    "-i",
    "-u",
    "node",
    container,
    "node",
    "-e",
    "require('fs').writeFileSync('/tmp/lendloop-credentials.json',require('fs').readFileSync(0),{mode:0o600,flag:'wx'})",
  ],
  { input: JSON.stringify(credentials), stdio: ["pipe", "pipe", "pipe"] },
);
try {
  execFileSync(
    "docker",
    [
      "exec",
      "-u",
      "node",
      container,
      "n8n",
      "import:credentials",
      "--input=/tmp/lendloop-credentials.json",
      `--projectId=${project}`,
    ],
    { stdio: "pipe" },
  );
  execFileSync(
    "docker",
    [
      "exec",
      "-u",
      "node",
      container,
      "n8n",
      "import:workflow",
      "--separate",
      "--input=/workflows",
      `--projectId=${project}`,
    ],
    { stdio: "pipe" },
  );
} finally {
  execFileSync("docker", [
    "exec",
    container,
    "rm",
    "-f",
    "/tmp/lendloop-credentials.json",
  ]);
}
console.log(
  "Imported three draft workflows and two encrypted private-hop credentials into the owner's project. Nothing was published.",
);
