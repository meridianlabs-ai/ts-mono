import type { components } from "./generated";

type Schemas = components["schemas"];

export type UiStatus = Schemas["UiStatus"];
export type UiConfiguration = Schemas["UiConfiguration"];
export type UiInFlight = Schemas["UiInFlight"];
export type UiCalls = Schemas["UiCalls"];
export type UiCallsBucket = Schemas["UiCallsBucket"];
export type UiMonitors = Schemas["UiMonitors"];
export type UiMonitor = Schemas["UiMonitor"];
export type UiMonitorFailure = Schemas["UiMonitorFailure"];
export type UiModelRoles = Schemas["UiModelRoles"];
export type UiModelRoleUse = Schemas["UiModelRoleUse"];
export type UiModelUse = Schemas["UiModelUse"];
export type CallsWindow = UiCalls["window"];
export type UiSettingGroup = Schemas["UiSettingGroup"];
export type UiSetting = Schemas["UiSetting"];
export type SettingValue = UiSetting["value"];
export type SettingSource = UiSetting["source"];
export type UiProcess = Schemas["UiProcess"];
export type UiVersions = Schemas["UiVersions"];
export type UiSentinelNode = Schemas["UiSentinelNode"];
export type UiSentinelChildren = Schemas["UiSentinelChildren"];
export type UiStage = NonNullable<UiSentinelNode["stages"]>[number];
export type UiModelRole = Schemas["UiModelRole"];
export type UiGenerateSetting = Schemas["UiGenerateSetting"];
export type GenerateValue = UiGenerateSetting["value"];
export type UiEndpoint = Schemas["UiEndpoint"];
