import { execFileSync } from "node:child_process";
for (const id of ["LendLoopErrorV1", "LendLoopNotifyV1", "LendLoopOverdueV1"]) {
  try {
    execFileSync(
      "docker",
      [
        "exec",
        "lendloop-automation-n8n-1",
        "n8n",
        "publish:workflow",
        `--id=${id}`,
      ],
      { stdio: "pipe" },
    );
  } catch {
    throw new Error(
      `Could not publish ${id}; inspect the workflow in the local editor.`,
    );
  }
  console.log(`Published ${id}.`);
}
