import { ApiError } from "@tsmono/util";

import type {
  SettingValue,
  UiConfiguration,
  UiSetting,
  UiSettingGroup,
  UiStatus,
} from "../types/api-types";

import type { SentinelUiApi } from "./api";

/** The server answered, but not with the shape the app expects. */
export class UnexpectedResponseError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

const isUiStatus = (value: unknown): value is UiStatus =>
  isRecord(value) &&
  typeof value.serving === "boolean" &&
  typeof value.started === "string" &&
  typeof value.host === "string" &&
  typeof value.listen === "string" &&
  isNullableString(value.notice);

const isSettingValue = (value: unknown): value is SettingValue =>
  value === null ||
  typeof value === "boolean" ||
  typeof value === "number" ||
  typeof value === "string" ||
  (Array.isArray(value) && value.every((item) => typeof item === "string"));

const isUiSetting = (value: unknown): value is UiSetting =>
  isRecord(value) &&
  typeof value.key === "string" &&
  isSettingValue(value.value) &&
  typeof value.unlimited === "boolean" &&
  (value.source === null ||
    value.source === "file" ||
    value.source === "command line" ||
    value.source === "default") &&
  isSettingValue(value.default) &&
  typeof value.default_unlimited === "boolean";

const isUiSettingGroup = (value: unknown): value is UiSettingGroup =>
  isRecord(value) &&
  typeof value.name === "string" &&
  Array.isArray(value.settings) &&
  value.settings.every(isUiSetting);

const isUiConfiguration = (value: unknown): value is UiConfiguration =>
  isRecord(value) &&
  Array.isArray(value.groups) &&
  value.groups.every(isUiSettingGroup) &&
  (value.tasks_loaded === null || typeof value.tasks_loaded === "number") &&
  isNullableString(value.certificate_expires);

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
    const body: unknown = await response.json().catch(() => {
      throw new UnexpectedResponseError(`Response from ${path} is not JSON`);
    });
    if (!isT(body)) {
      throw new UnexpectedResponseError(
        `Unexpected response shape from ${path}`
      );
    }
    return body;
  };

  return {
    getStatus: () => getJson("api/status", isUiStatus),
    getConfiguration: () => getJson("api/configuration", isUiConfiguration),
  };
};
