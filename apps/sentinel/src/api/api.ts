import type {
  CallsResponse,
  CallsWindow,
  ConfigurationResponse,
  DecisionsResponse,
  EndedCallsResponse,
  EndpointsResponse,
  InFlightResponse,
  ModelRolesResponse,
  MonitorsResponse,
  RecentEventsResponse,
  SessionResponse,
  SessionsResponse,
  StatusResponse,
} from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<StatusResponse>;
  getConfiguration(): Promise<ConfigurationResponse>;
  getInFlight(): Promise<InFlightResponse>;
  getCalls(window: CallsWindow): Promise<CallsResponse>;
  getDecisions(): Promise<DecisionsResponse>;
  getRecentEvents(): Promise<RecentEventsResponse>;
  getSessions(): Promise<SessionsResponse>;
  /** One session and the rows its page lists, by the number the server gave it. */
  getSession(number: number): Promise<SessionResponse>;
  getEndedCalls(): Promise<EndedCallsResponse>;
  getMonitors(): Promise<MonitorsResponse>;
  getModelRoles(): Promise<ModelRolesResponse>;
  getEndpoints(): Promise<EndpointsResponse>;
}
