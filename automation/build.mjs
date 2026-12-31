import ts from "typescript";
import { readFile, writeFile } from "node:fs/promises";
const source = await readFile(
  new URL("../shared/transport.ts", import.meta.url),
  "utf8",
);
const result = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
  },
});
await writeFile(
  new URL("adapter/transport.mjs", import.meta.url),
  "// Generated from shared/transport.ts. Do not edit.\n" + result.outputText,
);
