import type {
  CallsWindow,
  UiCalls,
  UiConfiguration,
  UiEndpoints,
  UiInFlight,
  UiModelRoles,
  UiMonitors,
  UiStatus,
} from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<UiStatus>;
  getConfiguration(): Promise<UiConfiguration>;
  getInFlight(): Promise<UiInFlight>;
  getCalls(window: CallsWindow): Promise<UiCalls>;
  getMonitors(): Promise<UiMonitors>;
  getModelRoles(): Promise<UiModelRoles>;
  getEndpoints(): Promise<UiEndpoints>;
}
