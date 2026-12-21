import type { UiConfiguration, UiInFlight, UiStatus } from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<UiStatus>;
  getConfiguration(): Promise<UiConfiguration>;
  getInFlight(): Promise<UiInFlight>;
}
