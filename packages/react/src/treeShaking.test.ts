import { build, type Plugin, type Rolldown } from "vite";
import { describe, expect, it } from "vitest";

const ENTRY = "virtual:tree-shaking-entry";

const srcPath = (relative: string) =>
  decodeURIComponent(new URL(relative, import.meta.url).pathname);

const entryPlugin = (code: string): Plugin => ({
  name: "tree-shaking-entry",
  resolveId: (id) => (id === ENTRY ? `\0${ENTRY}` : undefined),
  load: (id) => (id === `\0${ENTRY}` ? code : undefined),
});

/** Bundle `code` as an app entry the way the apps' Vite builds do. */
const bundle = async (code: string) => {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [entryPlugin(code)],
    build: {
      write: false,
      minify: false,
      rolldownOptions: { input: ENTRY },
    },
  });
  const outputs: Rolldown.RolldownOutput[] = Array.isArray(result)
    ? result
    : "output" in result
      ? [result]
      : [];
  const files = outputs.flatMap((o) => o.output);
  return {
    chunks: files.filter((f) => f.type === "chunk"),
    css: files
      .flatMap((f) =>
        f.type === "asset" && f.fileName.endsWith(".css")
          ? [
              typeof f.source === "string"
                ? f.source
                : new TextDecoder().decode(f.source),
            ]
          : []
      )
      .join("\n"),
  };
};

const HEAVY_MODULES =
  /asciinema|markdown-it|mathjax|prismjs|@vscode-elements|AnsiDisplayRich|markdownPipeline/;

// Relies on the package.json `sideEffects` list: without it, the barrels keep
// every module whose top level calls a function, and with them their lazy
// import()s of MathJax, the asciinema player and Prism.
describe("tree shaking", () => {
  it("bundles only the light components an app imports", async () => {
    const { chunks, css } = await bundle(`
      import { Card, CardBody, CardHeader, ErrorPanel, LoadingBar } from ${JSON.stringify(srcPath("./components/index.ts"))};
      import { Icon } from ${JSON.stringify(srcPath("./icons/index.ts"))};
      import { defaultRetry } from ${JSON.stringify(srcPath("./index.ts"))};
      console.log(Card, CardBody, CardHeader, ErrorPanel, LoadingBar, Icon, defaultRetry);
    `);

    expect(chunks.map((c) => c.fileName)).toHaveLength(1);
    const moduleIds = chunks.flatMap((c) => c.moduleIds);
    expect(moduleIds.filter((id) => HEAVY_MODULES.test(id))).toEqual([]);
    // Plain CSS imported for its side effect must survive.
    expect(css).toContain(".inspect-icon-16::before");
  });

  it("keeps the Prism manual-mode setup that is imported only for its side effect", async () => {
    const { chunks } = await bundle(`
      import { usePrismHighlight } from ${JSON.stringify(srcPath("./hooks/index.ts"))};
      console.log(usePrismHighlight);
    `);

    const highlighter = chunks.find((c) =>
      c.moduleIds.some((id) => id.endsWith("/hooks/prismHighlighter.ts"))
    );
    expect(highlighter?.moduleIds).toContainEqual(
      expect.stringMatching(/\/hooks\/prismManual\.ts$/)
    );
  });
});
