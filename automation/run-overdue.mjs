import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
let output;
try {
  output = execFileSync(
    "docker",
    [
      "exec",
      "-e",
      "N8N_RUNNERS_BROKER_PORT=5680",
      "lendloop-automation-n8n-1",
      "n8n",
      "execute",
      "--id=LendLoopOverdueV1",
      "--rawOutput",
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    },
  );
} catch (error) {
  await writeFile(
    new URL(".private/overdue-execution.log", import.meta.url),
    String(error.stdout ?? "") + String(error.stderr ?? ""),
    { mode: 0o600 },
  );
  console.log(
    "Overdue execution did not complete; private diagnostics saved locally. No credential data was printed.",
  );
  process.exit(1);
}
await writeFile(
  new URL(".private/overdue-execution.log", import.meta.url),
  output,
  { mode: 0o600 },
);
let result;
for (
  let start = output.indexOf("{");
  start >= 0;
  start = output.indexOf("{", start + 1)
) {
  try {
    result = JSON.parse(output.slice(start));
    break;
  } catch {}
}
if (!result)
  throw new Error("Could not parse workflow output; see private diagnostics.");
const run = result.data?.resultData ?? result.resultData;
const summary =
  run?.runData?.["Check permanent failures"]?.at(-1)?.data?.main?.[0]?.[0]
    ?.json;
if (!summary || summary.result !== "complete") {
  console.log(
    JSON.stringify({
      status: result.status ?? result.finished,
      error: run?.error?.name ?? null,
      lastNode: run?.lastNodeExecuted ?? null,
      nodes: Object.keys(run?.runData ?? {}),
    }),
  );
  process.exit(1);
}
await writeFile(
  new URL(".private/overdue-live.json", import.meta.url),
  JSON.stringify({ checkedAt: new Date().toISOString(), ...summary }, null, 2) +
    "\n",
);
console.log(JSON.stringify(summary));
