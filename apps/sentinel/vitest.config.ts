import { defineConfig } from "vitest/config";

import { splitTestEnvironments } from "@tsmono/vitest-config";

export default splitTestEnvironments(
  defineConfig({
    test: {
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: [
        "src/test/setup-tz.ts",
        "src/test/setup-msw.ts",
        "src/test/setup-dom.ts",
      ],
    },
  }),
  import.meta.dirname
);
