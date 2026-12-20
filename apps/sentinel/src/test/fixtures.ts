import type { UiStatus } from "../types/api-types";

export const STATUS = {
  serving: true,
  started: "2026-01-02T03:04:05Z",
  host: "sentinel-1",
  listen: "127.0.0.1:8900",
  notice: null,
} satisfies UiStatus;
