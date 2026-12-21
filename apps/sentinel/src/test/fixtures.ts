import type { UiConfiguration, UiSetting, UiStatus } from "../types/api-types";

export const STATUS = {
  serving: true,
  started: "2026-01-02T03:04:05Z",
  host: "sentinel-1",
  listen: "127.0.0.1:8900",
  notice: null,
} satisfies UiStatus;

export const setting = (
  key: string,
  fields: Partial<Omit<UiSetting, "key">> = {}
): UiSetting => ({
  key,
  value: null,
  unlimited: false,
  source: "default",
  default: null,
  default_unlimited: false,
  ...fields,
});

const atDefault = (key: string, value: UiSetting["value"]): UiSetting =>
  setting(key, { value, default: value });

export const CONFIGURATION = {
  groups: [
    {
      name: "Files",
      settings: [
        setting("sentinel", {
          value: "/etc/sentinel/sentinel.yaml",
          source: "command line",
        }),
        setting("tasks", { value: "/etc/sentinel/tasks", source: "file" }),
        setting("tls.cert", {
          value: "/etc/sentinel/tls/sidecar.crt",
          source: "file",
        }),
      ],
    },
    {
      name: "Network",
      settings: [
        atDefault("host", "127.0.0.1"),
        atDefault("port", 8900),
        setting("envoy.headers", {
          value: ["x-run-id", "x-agent"],
          source: "file",
          default: [],
        }),
        atDefault("eval_port", null),
      ],
    },
    {
      name: "Judging",
      settings: [
        setting("judging_timeout", {
          value: 300.0,
          source: "file",
          default: 600.0,
        }),
        setting("review_timeout", {
          value: 120,
          source: "file",
          default_unlimited: true,
        }),
        atDefault("keepalive", 15),
      ],
    },
    {
      name: "Evals and tasks",
      settings: [
        atDefault("runtime_task_registration", true),
        setting("withhold_results", {
          value: false,
          source: "command line",
          default: false,
        }),
        setting("task_expiry", {
          unlimited: true,
          source: "command line",
          default: 2592000.0,
        }),
      ],
    },
    {
      name: "Record log",
      settings: [atDefault("record_log_fallback", "fail_open")],
    },
  ],
  tasks_loaded: 4,
  certificate_expires: "2027-06-01T00:00:00Z",
} satisfies UiConfiguration;
