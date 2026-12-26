import type { SeenSample } from "../../types/api-types";

// Each list is the keys of a record over the server's own type, so that a
// value the server gains fails to compile here until it is offered too.
const keys = <Key extends string>(record: Record<Key, true>): string[] =>
  Object.keys(record);

/** What a session, or a call's session, can be. */
export const CLIENTS: readonly string[] = ["eval", "agent"];

/** Whether a session has something in progress now. */
export const ACTIVITY: readonly string[] = ["active", "idle"];

/** Whether a sample's details can be opened now. */
export const AVAILABLE: readonly string[] = ["available", "not available"];

/** The states a sample can be in. */
export const STATES: readonly string[] = keys<SeenSample["state"]>({
  open: true,
  terminated: true,
  finished: true,
});
