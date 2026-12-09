import type { ModelEvent } from "../types";

/**
 * Whether a model call returned no message outside the agent's turns.
 *
 * Native compaction logs its provider requests as model events with no
 * message and a non-agent origin: "compaction", or an enclosing scope's
 * origin such as "scorer". They are not turns of the conversation. An agent
 * turn with no message (e.g. a sentinel's refusal), a bridged agent's
 * "utility" request with none (a sidecar ending it) and logs that predate
 * `origin` still count as turns. Mirrors inspect_ai's log recovery.
 */
export const modelCallAddsNoTurn = (event: ModelEvent): boolean =>
  event.output.choices.length === 0 &&
  event.origin != null &&
  event.origin !== "agent" &&
  event.origin !== "utility";
