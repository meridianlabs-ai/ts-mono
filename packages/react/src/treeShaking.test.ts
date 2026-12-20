import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { build, type Plugin, type Rolldown } from "vite";
import { describe, expect, it } from "vitest";

const ENTRY = "virtual:tree-shaking-entry";
const SRC = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const entryPlugin = (code: string): Plugin => ({
  name: "tree-shaking-entry",
  resolveId: (id) => (id === ENTRY ? `\0${ENTRY}` : undefined),
  load: (id) => (id === `\0${ENTRY}` ? code : undefined),
});

/** Module ids, relative to the repo root, of `code` bundled with Vite's default build. */
const bundledModules = async (code: string) => {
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
  return outputs
    .flatMap((o) => o.output)
    .flatMap((f) => (f.type === "chunk" ? f.moduleIds : []))
    .map((id) => relative(REPO_ROOT, id));
};

const importFrom = (bindings: string, relativePath: string) =>
  `import { ${bindings} } from ${JSON.stringify(join(SRC, relativePath))};`;

const HEAVY_MODULE =
  /node_modules\/(asciinema-player|mathjax[^/]*|markdown-it[^/]*|prismjs|@vscode-elements)\/|packages\/react\/src\/components\/(AnsiDisplayRich|markdownPipeline)\./;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "test" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) &&
      !/\.(test|stories)\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });

const BARE_RELATIVE_IMPORT = /^import\s+["'](\.{1,2}\/[^"']+)["']/gm;

/** Relative non-CSS modules imported only for what they do on load. */
const effectOnlyImports = () =>
  sourceFiles(SRC).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(BARE_RELATIVE_IMPORT)]
      .map((match) => match[1] ?? "")
      .filter((specifier) => !specifier.endsWith(".css"))
      .map((specifier) => join(dirname(file), specifier))
  );

describe("tree shaking with the package.json sideEffects list", () => {
  it("leaves MathJax, the asciinema player, Prism and markdown out of an app using light components", async () => {
    const modules = await bundledModules(
      [
        importFrom(
          "Card, CardBody, CardHeader, ErrorPanel, LoadingBar",
          "components/index.ts"
        ),
        importFrom("Icon", "icons/index.ts"),
        importFrom("defaultRetry", "index.ts"),
        "console.log(Card, CardBody, CardHeader, ErrorPanel, LoadingBar, Icon, defaultRetry);",
      ].join("\n")
    );

    expect(modules).toContainEqual(
      expect.stringMatching(/components\/Card\.tsx$/)
    );
    expect(modules.filter((id) => HEAVY_MODULE.test(id))).toEqual([]);
  });

  it("keeps every module imported only for its side effect", async () => {
    const targets = effectOnlyImports();
    expect(targets.length).toBeGreaterThan(0);

    for (const target of targets) {
      const modules = await bundledModules(`import ${JSON.stringify(target)};`);
      expect(
        modules,
        `${relative(SRC, target)} is imported bare but not listed in package.json sideEffects`
      ).toContainEqual(
        expect.stringMatching(
          new RegExp(`^${relative(REPO_ROOT, target)}\\.tsx?$`)
        )
      );
    }
  });
});
