import type { UiStatus } from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<UiStatus>;
}
