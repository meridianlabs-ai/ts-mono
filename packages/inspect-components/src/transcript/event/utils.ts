import { compactionError } from "@tsmono/inspect-common/utils";
import {
  formatDateTime,
  formatNumber,
  formatTime,
  toTitleCase,
} from "@tsmono/util";

import { kSandboxSignalName } from "../transform/fixups";
import { instanceLabel } from "../transform/toolSentinels";
import type { EventType } from "../types";

const sampleLimitTitles: Record<string, string> = {
  custom: "Custom Limit Exceeded",
  time: "Time Limit Exceeded",
  message: "Message Limit Exceeded",
  token: "Token Limit Exceeded",
  turn: "Turn Limit Exceeded",
  operator: "Operator Canceled",
  working: "Execution Time Limit Exceeded",
  cost: "Cost Limit Exceeded",
};

// Sentinel strings stamped on `ModelEvent.error` when an in-flight generate
// call is cancelled rather than failing. Mirrors Python's `CANCEL_ERRORS`
// (inspect_ai.event._model) — fixed strings so they round-trip through the log.
const cancelErrors = new Set([
  "Cancelled by operator",
  "Cancelled by limit",
  "Cancelled by system",
]);

/** True when a model error is a cancel sentinel (not a genuine failure). */
export const isCancelError = (error?: string | null): boolean =>
  !!error && cancelErrors.has(error);

const approvalDecisionLabels: Record<string, string> = {
  approve: "Approved",
  reject: "Rejected",
  terminate: "Terminated",
  escalate: "Escalated",
  modify: "Modified",
};

const reviewDecisionLabels: Record<string, string> = {
  continue: "Reviewed",
  terminate: "Terminated",
  escalate: "Escalated",
};

/**
 * Returns the base title string for any event type.
 * Used by both event rendering components and search text extraction.
 */
export const eventTitle = (event: EventType): string => {
  switch (event.event) {
    case "model":
      return event.role
        ? `Model Call (${event.role}): ${event.model}`
        : `Model Call: ${event.model}`;
    case "tool": {
      let title = event.view?.title || event.function;
      if (event.view?.title) {
        title = title.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
          if (!Object.hasOwn(event.arguments, key)) return match;
          const val = event.arguments[key as keyof typeof event.arguments];
          return typeof val === "string" ? val : JSON.stringify(val);
        });
      }
      return `Tool: ${title}`;
    }
    case "message":
      return `Message: ${event.message.role}`;
    case "error":
      return "Error";
    case "logger":
      return event.message.level;
    case "info":
      return "Info" + (event.source ? ": " + event.source : "");
    case "compaction": {
      const source =
        event.source && event.source !== "inspect" ? event.source : "";
      const title =
        compactionError(event) !== undefined
          ? "Compaction failed"
          : "Compaction";
      return title + source;
    }
    case "step":
      if (event.name === kSandboxSignalName) return "Sandbox Events";
      if (event.name === "init") return "Init";
      if (event.name === "sample_init") return "Sample Init";
      return event.type
        ? `${event.type}: ${event.name}`
        : `Step: ${event.name}`;
    case "subtask":
      return event.type === "fork"
        ? `Fork: ${event.name}`
        : `Subtask: ${event.name}`;
    case "span_begin":
      if (event.span_id === kSandboxSignalName) return "Sandbox Events";
      if (event.name === "init") return "Init";
      if (event.name === "sample_init") return "Sample Init";
      return event.type
        ? `${event.type}: ${event.name}`
        : `Step: ${event.name}`;
    case "score":
      return (event.intermediate ? "Intermediate " : "") + "Score";
    case "score_edit":
      return "Edit Score";
    case "sample_init":
      return "Sample";
    case "sample_limit":
      return sampleLimitTitles[event.type] ?? event.type;
    case "input":
      return "Input";
    case "approval":
      return approvalDecisionLabels[event.decision] ?? event.decision;
    case "review":
      return reviewDecisionLabels[event.decision] ?? event.decision;
    case "sentinel":
      return event.status === "reported"
        ? `Sentinel ${toTitleCase(event.kind)}: ${instanceLabel(event)}`
        : `Sentinel ${toTitleCase(event.kind)} (${event.status}): ${instanceLabel(event)}`;
    case "sandbox":
      return `Sandbox: ${event.action}`;
    case "communication":
      return `Communication: ${event.kind}`;
    case "swarm":
      return `Swarm: ${event.kind}`;
    default:
      return "";
  }
};

export const formatTiming = (timestamp: string, working_start?: number) => {
  if (working_start) {
    return `${formatDateTime(new Date(timestamp))}\n@ working time: ${formatTime(working_start)}`;
  } else {
    return formatDateTime(new Date(timestamp));
  }
};

export const formatTitle = (
  title: string,
  total_tokens?: number,
  working_start?: number | null,
  role?: string
) => {
  const titleWithRole = role ? `${title} – ${role} –` : title;
  const subItems: string[] = [];
  if (total_tokens) {
    subItems.push(`${formatNumber(total_tokens)} tokens`);
  }
  if (working_start) {
    subItems.push(formatTime(working_start));
  }
  const subtitle = subItems.length > 0 ? ` (${subItems.join(", ")})` : "";
  return `${titleWithRole}${subtitle}`;
};
