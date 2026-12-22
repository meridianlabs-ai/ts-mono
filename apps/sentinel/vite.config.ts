import { resolve } from "path";

import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vite";

import {
  copyDistToPythonRepo,
  warnIfWatchingWithoutSubmodule,
} from "../../tooling/python-repo/index.js";
import {
  contentSecurityPolicy,
  inlineThemeBootstrap,
  VIEWER_CSP_DIRECTIVES,
} from "../../tooling/vite-plugins/index.js";

const sentinelServerUrl =
  process.env.SENTINEL_UI_URL ?? "http://127.0.0.1:8910";

export default defineConfig({
  plugins: [
    react({
      // Rust React Compiler via SWC; see apps/scout/vite.config.ts.
      useAtYourOwnRisk_mutateSwcOptions(options) {
        options.jsc ??= {};
        options.jsc.transform ??= {};
        options.jsc.transform.reactCompiler = {
          panicThreshold: "all_errors",
        };
      },
    }),
    inlineThemeBootstrap(
      resolve(import.meta.dirname, "src/theme/bootstrap.ts")
    ),
    contentSecurityPolicy(VIEWER_CSP_DIRECTIVES),
    warnIfWatchingWithoutSubmodule("inspect_sentinel"),
    copyDistToPythonRepo("inspect_sentinel"),
  ],
  base: "",
  server: {
    port: 5179,
    strictPort: true,
    proxy: {
      "/api": { target: sentinelServerUrl, secure: false },
      "/login": { target: sentinelServerUrl, secure: false },
      "/health": { target: sentinelServerUrl, secure: false },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      output: {
        entryFileNames: `assets/[name]-[hash].js`,
        chunkFileNames: `assets/[name]-[hash].js`,
        assetFileNames: `assets/[name]-[hash].[ext]`,
      },
    },
  },
});
