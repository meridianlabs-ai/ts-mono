import { ApiError } from "@tsmono/util";

import type { UiStatus } from "../types/api-types";

import type { SentinelUiApi } from "./api";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isUiStatus = (value: unknown): value is UiStatus =>
  isRecord(value) &&
  typeof value.serving === "boolean" &&
  typeof value.started === "string" &&
  typeof value.host === "string" &&
  typeof value.listen === "string" &&
  (value.notice === null || typeof value.notice === "string");

export const apiServer = (customFetch?: typeof fetch): SentinelUiApi => {
  const fetchFn = customFetch ?? fetch;

  const getJson = async <T>(
    path: string,
    isT: (value: unknown) => value is T
  ): Promise<T> => {
    const response = await fetchFn(path, { credentials: "same-origin" });
    if (!response.ok) {
      throw new ApiError(
        response.status,
        response.statusText || `Request failed: ${response.status}`
      );
    }
    const body: unknown = await response.json();
    if (!isT(body)) {
      throw new Error(`Unexpected response shape from ${path}`);
    }
    return body;
  };

  return {
    getStatus: () => getJson("api/status", isUiStatus),
  };
};
