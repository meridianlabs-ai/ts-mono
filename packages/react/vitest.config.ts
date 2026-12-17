import { defineConfig } from "vitest/config";

import { splitTestEnvironments } from "@tsmono/vitest-config";

export default splitTestEnvironments(
  defineConfig({
    test: {
      setupFiles: ["./vitest.setup.ts"],
      // Vitest empties CSS by default; tests here need these two stylesheets.
      css: { include: [/mathjax\.css/, /MarkdownDiv\.css/] },
      // ansi-output ships a UMD file in a "type": "module" package, so Node
      // loads it with no exports; Vite's transform (as in the app) handles it.
      server: { deps: { inline: ["ansi-output"] } },
    },
  }),
  import.meta.dirname
);
