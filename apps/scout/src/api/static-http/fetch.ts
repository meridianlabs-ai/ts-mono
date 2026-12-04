import { decompress as decompressZstd } from "fzstd";

import { ApiError, asyncJsonParse, asyncJsonParseBytes } from "@tsmono/util";

export const joinUrl = (base: string, ...parts: string[]): string => {
  const trimmedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  const cleaned = parts
    .map((p) => p.replace(/^\/+|\/+$/g, ""))
    .filter((p) => p.length > 0);
  return [trimmedBase, ...cleaned].join("/");
};

const fetchOk = async (url: string): Promise<Response> => {
  const res = await fetch(url);
  if (!res.ok) {
    // ApiError so React Query's retry policy skips a 404 like the live client.
    throw new ApiError(
      res.status,
      `Failed to fetch ${url}: ${res.status} ${res.statusText}`
    );
  }
  return res;
};

export const fetchJson = async <T>(url: string): Promise<T> => {
  const res = await fetchOk(url);
  return asyncJsonParse<T>(await res.text());
};

export const fetchBytes = async (url: string): Promise<ArrayBuffer> => {
  const res = await fetchOk(url);
  return res.arrayBuffer();
};

/**
 * Fetch a `.json.zst` file: zstd-decompress (pure-JS fzstd, no wasm) then
 * parse — off the main thread for large payloads.
 */
export const fetchJsonZst = async <T>(url: string): Promise<T> => {
  const bytes = await fetchBytes(url);
  return asyncJsonParseBytes<T>(decompressZstd(new Uint8Array(bytes)));
};

// 404, or 403 from S3-style hosts that hide missing keys, means "no". Other
// failures reject so React Query retries instead of caching false.
export const urlExists = async (url: string): Promise<boolean> => {
  const res = await fetch(url, { method: "HEAD" });
  if (res.status === 404 || res.status === 403) return false;
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return true;
};
