import type {
  ChatMessage,
  ChatMessageTool,
} from "@tsmono/inspect-common/types";

// ChatView mounts a whole list at once. A 20,000-message list reached 1.4 GiB in Chrome.
// Keep oversized input lists out of the model panel and its Find results.
export function modelPanelInput(
  messages: ChatMessage[]
): ChatMessage[] | undefined {
  return messages.length < 20_000 ? messages : undefined;
}

export interface RecentInputMessagesOptions {
  /** Agent tool results were filtered from input (shown on AgentCard instead). */
  agentResultsFiltered: boolean;
  /** Whether the client renders tool events (tool messages hide here if so). */
  hasToolEvents: boolean | undefined;
  /** Ids of the tool events at the model event's level. When set, only a tool
   *  message whose call has one of these events hides here. */
  toolEventIds?: ReadonlySet<string>;
}

/**
 * The user/system messages which immediately preceded a model call — the
 * "recent messages" panel of ModelEventView. Walks backward from the end of
 * the input, collecting trailing user/system messages (and tool messages no
 * tool event shows), stopping at the first assistant/tool message. Everything earlier is hidden behind "show all messages".
 */
export function recentInputMessages(
  input: ChatMessage[],
  options: RecentInputMessagesOptions
): ChatMessage[] {
  // Newest first, reversed once: Find runs this for every model event of a
  // sample, so a long run has to stay linear.
  const result: ChatMessage[] = [];

  if (!options.agentResultsFiltered) {
    // if there is an assistant message immediately before then include this
    // (as it could be an assistant compaction message)
    let offset: number | undefined = undefined;
    const lastMessage = input.at(-1);
    if (lastMessage?.role === "assistant") {
      result.push(lastMessage);
      offset = -1;
    }

    for (const msg of input.slice(offset).reverse()) {
      if (
        (msg.role === "user" && !msg.tool_call_id) ||
        msg.role === "system" ||
        // tool messages are shown here unless a tool event shows them
        (msg.role === "tool" && !shownByToolEvent(msg, options))
      ) {
        result.push(msg);
      } else if (msg.role === "tool" && options.toolEventIds !== undefined) {
        // with per-call coverage, a result its tool event shows is skipped
        // rather than ending the turn, so the turn's other results still show
        continue;
      } else {
        break;
      }
    }
    result.reverse();
  }

  // Multi-Agent V2 forks copy the parent's context into the child as
  // user/system messages only, so the walk above finds no assistant/tool
  // message to stop at and classifies the entire forked history as recent.
  // Only in that degenerate case (whole input consumed), fall back to the
  // real turn boundary: the last inter-agent handoff message.
  if (result.length === input.length && result.length > 0) {
    const lastHandoff = result.findLastIndex(isAgentHandoffMessage);
    if (lastHandoff > 0) {
      return result.slice(lastHandoff);
    }
  }

  return result;
}

const shownByToolEvent = (
  message: ChatMessageTool,
  options: RecentInputMessagesOptions
): boolean => {
  if (options.hasToolEvents === false) {
    return false;
  }
  if (options.toolEventIds === undefined) {
    return true;
  }
  return (
    !!message.tool_call_id && options.toolEventIds.has(message.tool_call_id)
  );
};

/**
 * A user message the agent bridge synthesized from a Codex Multi-Agent V2
 * `agent_message` item (inter-agent handoff). The bridge preserves the raw
 * item on ContentText.internal for native replay; its presence marks the
 * message as the start of the receiving agent's turn.
 */
export function isAgentHandoffMessage(message: ChatMessage): boolean {
  if (message.role !== "user" || typeof message.content === "string") {
    return false;
  }
  return message.content.some(
    (content) =>
      content.type === "text" &&
      typeof content.internal === "object" &&
      content.internal !== null &&
      !Array.isArray(content.internal) &&
      "agent_message" in content.internal
  );
}
