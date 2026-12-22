import type {
  CallsResponse,
  CallsWindow,
  ConfigurationResponse,
  EndpointsResponse,
  InFlightResponse,
  ModelRolesResponse,
  MonitorsResponse,
  StatusResponse,
} from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<StatusResponse>;
  getConfiguration(): Promise<ConfigurationResponse>;
  getInFlight(): Promise<InFlightResponse>;
  getCalls(window: CallsWindow): Promise<CallsResponse>;
  getMonitors(): Promise<MonitorsResponse>;
  getModelRoles(): Promise<ModelRolesResponse>;
  getEndpoints(): Promise<EndpointsResponse>;
}
