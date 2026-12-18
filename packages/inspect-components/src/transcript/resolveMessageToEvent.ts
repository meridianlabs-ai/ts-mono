/**
 * Resolves a message ID to the best matching event in a TimelineSpan tree.
 *
 * Used by the timeline view to navigate from a citation (which references a
 * message ID) to the corresponding event — either scrolling directly to it,
 * scrolling to an agent card that displays it, or selecting a swimlane first.
 */

import { pooledInput } from "./modelInput";
import type { TimelineEvent, TimelineSpan } from "./timeline/core";
import { computeFlatSwimlaneRows, isSingleSpan } from "./timeline/swimlaneRows";

// =============================================================================
// Public API
// =============================================================================

export interface ResolvedMessageEvent {
  /** The event/node ID to scroll to in the visible event list. */
  eventId: string;
  /**
   * If non-null, the immediate child agent span that must be selected first.
   * The UI selects this span's swimlane row (which changes the visible
   * event list), then scrolls to `eventId` within it.
   */
  agentSpanId: string | null;
  /**
   * If set, the swimlane row key of the branch that contains the match.
   * The UI selects this branch row (which forces showBranches on and
   * changes the visible event list) before scrolling to `eventId`.
   * Mutually exclusive with `agentSpanId` in practice — branch resolution
   * only runs as a fallback after main content / agent walking fails.
   */
  branchRowKey?: string;
}

/**
 * Resolves a message ID to the best matching event in the timeline tree.
 *
 * Returns the event/node ID to scroll to and, if the match is inside a child
 * agent span, the agent span ID to select first. Returns undefined if no
 * match is found.
 */
export function resolveMessageToEvent(
  messageId: string,
  root: TimelineSpan
): ResolvedMessageEvent | undefined {
  const best = walkContent(messageId, root.content, null);
  if (!best) return undefined;
  return { eventId: best.eventId, agentSpanId: best.agentSpanId };
}

/**
 * Walks branches across the timeline tree to find a message. Returns the
 * first branch hit (in swimlane row order — latest fork first) along with
 * the branch's swimlane row key so the caller can select that row.
 *
 * Use this as a fallback when `resolveMessageToEvent` returns undefined
 * for the main content tree.
 */
export function resolveMessageInBranches(
  messageId: string,
  root: TimelineSpan
): ResolvedMessageEvent | undefined {
  // Force branches + utility on so we get every possible branch row key.
  // The row keys are constructed by computeFlatSwimlaneRows; reusing it
  // here keeps key generation in one place.
  const rows = computeFlatSwimlaneRows(root, {
    includeUtility: true,
    showBranches: true,
  });

  for (const row of rows) {
    if (!row.branch) continue;
    for (const rowSpan of row.spans) {
      const agents = isSingleSpan(rowSpan) ? [rowSpan.agent] : rowSpan.agents;
      for (const agent of agents) {
        const match = walkContent(messageId, agent.content, null);
        if (match) {
          return {
            eventId: match.eventId,
            agentSpanId: match.agentSpanId,
            branchRowKey: row.key,
          };
        }
      }
    }
  }
  return undefined;
}

/**
 * Resolves an event id (event uuid or span node id) to its swimlane target
 * in the main content tree: the *innermost* enclosing agent span (if any)
 * whose row must be selected before the event list contains the target.
 *
 * The event-id analogue of `resolveMessageToEvent`, but matching node
 * identity instead of message ids, and resolving to the deepest agent row
 * rather than one level down — every nested agent has its own selectable
 * row, so the deepest one is what renders the target inline.
 */
export function resolveEventToSpan(
  eventId: string,
  root: TimelineSpan
): ResolvedMessageEvent | undefined {
  return walkContentForEvent(eventId, root.content, null);
}

/**
 * Branch fallback for `resolveEventToSpan` — walks every branch row and
 * returns the first hit along with the branch's swimlane row key.
 */
export function resolveEventInBranches(
  eventId: string,
  root: TimelineSpan
): ResolvedMessageEvent | undefined {
  const rows = computeFlatSwimlaneRows(root, {
    includeUtility: true,
    showBranches: true,
  });

  for (const row of rows) {
    if (!row.branch) continue;
    for (const rowSpan of row.spans) {
      const agents = isSingleSpan(rowSpan) ? [rowSpan.agent] : rowSpan.agents;
      for (const agent of agents) {
        const match = walkContentForEvent(eventId, agent.content, null);
        if (match) {
          return { ...match, branchRowKey: row.key };
        }
      }
    }
  }
  return undefined;
}

/**
 * The first model-event (turn-anchor) id within each agent lane, keyed by the
 * innermost enclosing agent span id; the `null` key is the main (top-level)
 * lane. Mirrors `resolveEventToSpan`'s innermost-agent walk so the lane a
 * returned anchor resolves back to (via `resolveEventToSpan`) is the lane it
 * came from — letting a lane switch be encoded as `?event=<that anchor>`.
 */
export function computeLaneFirstAnchors(
  root: TimelineSpan
): Map<string | null, string> {
  const first = new Map<string | null, string>();
  const walk = (
    content: ReadonlyArray<TimelineEvent | TimelineSpan>,
    agentContext: string | null
  ): void => {
    for (const item of content) {
      if (item.type === "event") {
        if (item.event.event === "model" && !first.has(agentContext)) {
          const uuid = (item.event as { uuid?: string | null }).uuid;
          if (uuid) first.set(agentContext, uuid);
        }
      } else {
        const childContext = item.spanType === "agent" ? item.id : agentContext;
        walk(item.content, childContext);
      }
    }
  };
  walk(root.content, null);
  return first;
}

function walkContentForEvent(
  eventId: string,
  content: ReadonlyArray<TimelineEvent | TimelineSpan>,
  agentContext: string | null
): ResolvedMessageEvent | undefined {
  for (const item of content) {
    if (item.type === "event") {
      const uuid = (item.event as { uuid?: string | null }).uuid;
      if (uuid === eventId) return { eventId, agentSpanId: agentContext };
    } else {
      // Track the *innermost* enclosing agent: every agent at every depth
      // gets its own selectable swimlane row, and selecting an outer agent
      // renders a nested one as a card (not its events). So a deep link must
      // resolve to the deepest agent row that makes the target inline.
      const childContext = item.spanType === "agent" ? item.id : agentContext;
      if (item.id === eventId) return { eventId, agentSpanId: agentContext };
      const found = walkContentForEvent(eventId, item.content, childContext);
      if (found) return found;
    }
  }
  return undefined;
}

// =============================================================================
// Match priorities — lower number = higher priority
// =============================================================================

const PRIORITY_MODEL_OUTPUT = 1;
const PRIORITY_AGENT_CARD_RESULT = 2;
const PRIORITY_TOOL_MESSAGE_ID = 3;
const PRIORITY_TOOL_CALL_BRIDGE = 3.5;
const PRIORITY_MODEL_INPUT = 4;

interface Match {
  priority: number;
  eventId: string;
  agentSpanId: string | null;
}

// =============================================================================
// Tree walking
// =============================================================================

/**
 * Walk content items, collecting matches and returning the highest priority.
 *
 * `agentContext` tracks the immediate child agent span we're inside (if any).
 * For deeply nested agents, this stays as the first agent below root —
 * we navigate one level at a time.
 */
function walkContent(
  messageId: string,
  content: ReadonlyArray<TimelineEvent | TimelineSpan>,
  agentContext: string | null
): Match | null {
  let best: Match | null = null;

  // Pre-collect agent span IDs at this level for agent card result detection
  const agentSpanIds = new Set<string>();
  // Pre-collect tool event IDs (tool call IDs) at this level for tool_call_id bridge
  // Maps tool_call_id → event uuid
  const toolCallIdToUuid = new Map<string, string>();
  for (const item of content) {
    if (item.type === "span" && item.spanType === "agent") {
      agentSpanIds.add(item.id);
    } else if (item.type === "event" && item.event.event === "tool") {
      const toolEvent = item.event;
      if (toolEvent.uuid && toolEvent.id) {
        toolCallIdToUuid.set(toolEvent.id, toolEvent.uuid);
      }
    }
  }

  for (const item of content) {
    if (item.type === "event") {
      // Check this event for message ID matches
      const match = matchEvent(
        messageId,
        item,
        agentContext,
        agentSpanIds,
        toolCallIdToUuid
      );
      if (match && (!best || match.priority < best.priority)) {
        best = match;
      }
    } else {
      // TimelineSpan — determine context for recursion
      if (item.spanType === "agent") {
        // Agent span: set agent context if not already inside one
        const childContext = agentContext ?? item.id;
        const childBest = walkContent(messageId, item.content, childContext);
        if (childBest && (!best || childBest.priority < best.priority)) {
          best = childBest;
        }
      } else {
        // Non-agent span (init, scoring, tool): transparent — inherit context
        const childBest = walkContent(messageId, item.content, agentContext);
        if (childBest && (!best || childBest.priority < best.priority)) {
          best = childBest;
        }
      }
    }
  }

  return best;
}

// =============================================================================
// Event matching
// =============================================================================

/**
 * Return the best match within one event, breaking ties in message order.
 */
function matchEvent(
  messageId: string,
  item: TimelineEvent,
  agentContext: string | null,
  agentSpanIds: ReadonlySet<string>,
  toolCallIdToUuid: ReadonlyMap<string, string>
): Match | null {
  const event = item.event;
  const uuid = event.uuid;
  if (!uuid) return null;

  if (event.event === "model") {
    if (
      event.output.choices.some((choice) => choice.message.id === messageId)
    ) {
      return {
        priority: PRIORITY_MODEL_OUTPUT,
        eventId: uuid,
        agentSpanId: agentContext,
      };
    }

    // Duplicate IDs can bridge to different tools. Keep the first bridge
    // unless a later message links to a higher-priority agent card.
    let best: Match | null = null;
    for (const msg of pooledInput(event)?.lookup() ?? event.input) {
      if (msg.id !== messageId) continue;
      best ??= {
        priority: PRIORITY_MODEL_INPUT,
        eventId: uuid,
        agentSpanId: agentContext,
      };
      if (msg.role === "tool" && msg.tool_call_id) {
        const spanId = `agent-${msg.tool_call_id}`;
        if (agentSpanIds.has(spanId)) {
          return {
            priority: PRIORITY_AGENT_CARD_RESULT,
            eventId: spanId,
            agentSpanId: agentContext,
          };
        }
        const toolUuid = toolCallIdToUuid.get(msg.tool_call_id);
        if (toolUuid && best.priority === PRIORITY_MODEL_INPUT) {
          best = {
            priority: PRIORITY_TOOL_CALL_BRIDGE,
            eventId: toolUuid,
            agentSpanId: agentContext,
          };
        }
      }
      if (
        !agentSpanIds.size &&
        (!toolCallIdToUuid.size || best.priority === PRIORITY_TOOL_CALL_BRIDGE)
      ) {
        break;
      }
    }
    return best;
  }

  if (event.event === "tool" && event.message_id === messageId) {
    if (event.agent_span_id && agentSpanIds.has(event.agent_span_id)) {
      return {
        priority: PRIORITY_AGENT_CARD_RESULT,
        eventId: event.agent_span_id,
        agentSpanId: agentContext,
      };
    }
    return {
      priority: PRIORITY_TOOL_MESSAGE_ID,
      eventId: uuid,
      agentSpanId: agentContext,
    };
  }

  return null;
}
