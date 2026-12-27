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
  SampleResponse,
  SessionResponse,
  SessionsResponse,
  StatusResponse,
  TaskResponse,
  TaskSampleResponse,
  TaskSource,
  TasksResponse,
} from "../types/api-types";

export interface SentinelUiApi {
  getStatus(): Promise<StatusResponse>;
  getConfiguration(): Promise<ConfigurationResponse>;
  getInFlight(): Promise<InFlightResponse>;
  getCalls(window: CallsWindow): Promise<CallsResponse>;
  getDecisions(): Promise<DecisionsResponse>;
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
  /** The tasks the server has: the tasks folder's, and those evals registered. */
  getTasks(): Promise<TasksResponse>;
  /** One of those tasks, by where it was registered and its number. */
  getTask(registered: TaskSource, number: number): Promise<TaskResponse>;
  /** One sample of one of those tasks, by its place in the task. */
  getTaskSample(
    registered: TaskSource,
    task: number,
    number: number
  ): Promise<TaskSampleResponse>;
}
