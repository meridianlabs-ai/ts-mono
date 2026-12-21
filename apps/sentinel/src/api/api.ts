import type { UiConfiguration, UiStatus } from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<UiStatus>;
  getConfiguration(): Promise<UiConfiguration>;
}
