import JSON5 from "json5";

import { isRecord, type VSCodeApi } from "@tsmono/util";

import type { StaticBundleContext } from "./static-http/api-scout-static";

/** Which backend the viewer talks to; main.tsx builds the matching api. */
export type ApiSource =
  | { kind: "vscode"; vscodeApi: VSCodeApi }
  | { kind: "static"; context: StaticBundleContext }
  | { kind: "server" };

// The scout_context tag is the contract with the inspect_scout bundler.
// `?bundle=true&bundle_base=` is honored only on the Vite dev server: in a
// served build it would let any link point a trusted Scout origin at
// another host's data.
export const readBundleContext = (
  doc: Document,
  search: string,
  dev: boolean
): StaticBundleContext | undefined => {
  const text = doc.getElementById("scout_context")?.textContent;
  if (text) {
    try {
      const data: unknown = JSON5.parse(text);
      if (isRecord(data) && data["bundle"] === true) {
        const base = data["bundleBaseUrl"];
        return { bundleBaseUrl: typeof base === "string" ? base : undefined };
      }
    } catch (err) {
      console.warn("Failed to parse scout_context script tag", err);
    }
  }

  const params = new URLSearchParams(search);
  if (dev && params.get("bundle") === "true") {
    return { bundleBaseUrl: params.get("bundle_base") ?? undefined };
  }
  return undefined;
};

export const resolveApiSource = (
  vscodeApi: VSCodeApi | undefined,
  bundleContext: StaticBundleContext | undefined
): ApiSource => {
  if (vscodeApi) return { kind: "vscode", vscodeApi };
  if (bundleContext) return { kind: "static", context: bundleContext };
  return { kind: "server" };
};
