import type {
  Content,
  ContentData,
  ContentReasoning,
} from "@tsmono/inspect-common/types";
import type { ContentRenderingPolicy } from "@tsmono/react/components";
import { base64DataUriMimeType, formatNumber } from "@tsmono/util";

import { toTreeItems, treeItemValue } from "../content/recordTreeItems";

import { serverToolTexts } from "./server-tools/serverToolView";

/**
 * The reasoning text the chat view shows: the summary when the chain is
 * redacted (it is encrypted) or missing, otherwise the chain itself.
 * `summary` says which one it is; undefined when there is nothing to show.
 */
export const reasoningText = (
  item: ContentReasoning
): { text: string; summary: boolean } | undefined => {
  const summary = item.redacted || !item.reasoning;
  const text = summary ? item.summary : item.reasoning;
  return text ? { text, summary } : undefined;
};

/**
 * The text strings a message's content holds, one per part, for find and the
 * transcript's text exports. Media never contribute their base64 payloads:
 * exports get an `<image />`-style placeholder, and server tool calls give
 * their raw arguments and result. Find passes the content policy for
 * ordinary messages or "tool" for results drawn by ToolOutput.
 */
export const contentTexts = (
  content: string | readonly Content[],
  { shown }: { shown?: ContentRenderingPolicy | "tool" } = {}
): string[] => {
  if (typeof content === "string") return [content];
  const texts: string[] = [];
  for (const item of content) {
    switch (item.type) {
      case "text":
        texts.push(item.text);
        break;
      case "reasoning": {
        const reasoning = reasoningText(item);
        if (reasoning) texts.push(reasoning.text);
        break;
      }
      case "tool_use":
        if (shown === "tool") break;
        if (shown) {
          texts.push(...serverToolTexts(item, shown));
          break;
        }
        for (const text of [
          item.name,
          item.arguments,
          item.result,
          item.error,
        ]) {
          if (text) texts.push(text);
        }
        break;
      case "image":
      case "audio":
      case "video":
      case "data":
      case "document":
        if (!shown) {
          texts.push(`<${item.type} />`);
        } else if (shown === "tool" && item.type === "document") {
          texts.push(item.filename);
        } else if (shown === "tool" && item.type === "data") {
          appendToolDataTexts(texts, item.data);
        }
        break;
    }
  }
  return texts;
};

// Offscreen rows start with the tree's defaults. Mounted rows use DOM matches.
function appendToolDataTexts(texts: string[], data: ContentData["data"]) {
  for (const row of toTreeItems(data)) {
    texts.push(`${row.key}:`);
    const value = treeItemValue(row);
    if (value === null) continue;
    if (typeof value === "string") {
      if (/^\s*data:/i.test(value) && base64DataUriMimeType(value)) continue;
      texts.push(value.trim());
    } else {
      texts.push(
        typeof value === "number" ? formatNumber(value) : String(value)
      );
    }
  }
}
