import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "node",
    include: [
      "tests/backend.test.ts",
      "tests/domain.test.ts",
      "tests/transport.test.ts",
      "tests/automation/**/*.test.ts",
    ],
  },
});
