import type { ContentRenderingPolicy } from "@tsmono/react/components";

import { contentTexts } from "./contentText";
import type { ResolvedMessage } from "./messages";

/**
 * Extracts searchable text from a ResolvedMessage for find-in-page
 * functionality, as the chat view shows it under `policy`.
 */
export const messageSearchText = (
  resolved: ResolvedMessage,
  policy: ContentRenderingPolicy
): string[] => {
  const { message, toolMessages } = resolved;
  const texts = contentTexts(message.content, {
    shown: message.role === "tool" ? "tool" : policy,
  });
  if (message.role === "tool" && message.error) {
    texts.unshift(message.error.message);
  }

  if (message.role === "assistant" && message.tool_calls) {
    for (const toolCall of message.tool_calls) {
      if (toolCall.function) {
        texts.push(toolCall.function);
      }
      texts.push(JSON.stringify(toolCall.arguments));
    }
  }

  // Extract text from tool response messages
  for (const toolMsg of toolMessages) {
    // Tool function name (displayed as "tool: function_name")
    if (toolMsg.function) {
      texts.push(toolMsg.function);
    }
    if (toolMsg.error) {
      texts.push(toolMsg.error.message);
    } else {
      for (const text of contentTexts(toolMsg.content, { shown: "tool" })) {
        texts.push(text);
      }
    }
  }

  return texts;
};
