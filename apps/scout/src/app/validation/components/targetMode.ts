import type { JsonValue } from "@tsmono/inspect-common/types";

const kTargetModes = ["true", "false", "other", "unset"] as const;

export type TargetMode = (typeof kTargetModes)[number];

/** Radio values are the modes themselves; anything else is "nothing chosen". */
export const toTargetMode = (value: string): TargetMode =>
  kTargetModes.find((mode) => mode === value) ?? "unset";

/**
 * Determines the mode based on the target value.
 * - null/undefined = "unset" (user hasn't selected anything)
 * - "" (empty string) = "other" (user selected "Other" but hasn't typed a value)
 * - "true"/true = "true"
 * - "false"/false = "false"
 * - any other value = "other"
 */
export function getTargetMode(target?: JsonValue): TargetMode {
  if (target === undefined || target === null) {
    return "unset";
  }
  if (target === "true" || target === true) {
    return "true";
  }
  if (target === "false" || target === false) {
    return "false";
  }
  // Empty string or any other value = "other"
  return "other";
}
