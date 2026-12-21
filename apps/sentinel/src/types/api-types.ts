import type { components } from "./generated";

export type UiStatus = components["schemas"]["UiStatus"];
export type UiConfiguration = components["schemas"]["UiConfiguration"];
export type UiSettingGroup = components["schemas"]["UiSettingGroup"];
export type UiSetting = components["schemas"]["UiSetting"];
export type SettingValue = UiSetting["value"];
export type SettingSource = UiSetting["source"];
