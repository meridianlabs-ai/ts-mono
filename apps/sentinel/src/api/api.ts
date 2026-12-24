import type {
  CallResponse,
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
  SampleResponse,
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
  /** One sample of an eval and its calls, by the number the server gave it. */
  getSample(number: number): Promise<SampleResponse>;
  /** One call that ended and its steps, by the number the server gave it. */
  getCall(number: number): Promise<CallResponse>;
  getEndedCalls(): Promise<EndedCallsResponse>;
  getMonitors(): Promise<MonitorsResponse>;
  getModelRoles(): Promise<ModelRolesResponse>;
  getEndpoints(): Promise<EndpointsResponse>;
}
