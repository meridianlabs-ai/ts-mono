import { FC, ReactNode, useCallback } from "react";
import { useSearchParams } from "react-router";

import type { Event } from "@tsmono/inspect-common/types";
import { ChatView } from "@tsmono/inspect-components/chat";
import {
  TranscriptViewNodes,
  useEventNodes,
} from "@tsmono/inspect-components/transcript";
import { MarkdownReference } from "@tsmono/react/components";
import { getOwn } from "@tsmono/util";

import { scanResultRoute } from "../../router/url";
import { useScanRoute } from "../../router/useScanRoute";
import { useStore } from "../../state/store";
import { ScannerInput } from "../../types/api-types";
import {
  collapseScopes,
  resultCollapseKey,
} from "../transcript/collapseScopes";
import {
  isEventInput,
  isEventsInput,
  isMessageInput,
  isMessagesInput,
  isTranscriptInput,
  ScanResultSummary,
} from "../types";

import { eventsForDisplay } from "./scannerEvents";

export type MakeReferenceUrl = (
  ref: string,
  type: "message" | "event"
) => string | undefined;

export const useMarkdownRefs = (
  summary?: ScanResultSummary,
  inputData?: ScannerInput
) => {
  const { scansDir, scanPath, location } = useScanRoute();
  const [currentSearchParams] = useSearchParams();

  const buildUrl = (queryParams: string) => {
    if (!summary?.identifier || !scansDir) {
      return `?${queryParams}`;
    }
    // Start with current search params to preserve validation, etc.
    const mergedParams = new URLSearchParams(currentSearchParams);
    // Add/override with new params
    const newParams = new URLSearchParams(queryParams);
    for (const [key, value] of newParams) {
      mergedParams.set(key, value);
    }
    return `#${scanResultRoute(scansDir, scanPath, summary.identifier, mergedParams)}`;
  };

  const refs: MarkdownReference[] = summary
    ? toMarkdownRefs(
        summary,
        (refId: string, type: "message" | "event") => {
          if (type === "message") {
            return buildUrl(`message=${encodeURIComponent(refId)}`);
          } else {
            return buildUrl(`event=${encodeURIComponent(refId)}`);
          }
        },
        inputData,
        location ?? scanPath
      )
    : [];
  return refs;
};

export const toMarkdownRefs = (
  summary: ScanResultSummary,
  makeReferenceUrl: MakeReferenceUrl,
  inputData: ScannerInput | undefined,
  scanLocation: string
) => {
  const refLookup = referenceTable(
    resultCollapseKey(scanLocation, summary.identifier, "input"),
    inputData
  );

  const refs: MarkdownReference[] = [];
  for (const ref of summary.messageReferences) {
    const renderPreview = getOwn(refLookup, ref.id);
    const refUrl = makeReferenceUrl(ref.id, "message");
    if (ref.cite && (renderPreview || refUrl)) {
      refs.push({
        id: ref.id,
        cite: ref.cite,
        citePreview: renderPreview,
        citeUrl: refUrl,
      });
    }
  }

  for (const ref of summary.eventReferences) {
    const renderPreview = getOwn(refLookup, ref.id);
    const refUrl = makeReferenceUrl(ref.id, "event");
    if (ref.cite && (renderPreview || refUrl)) {
      refs.push({
        id: ref.id,
        cite: ref.cite,
        citePreview: renderPreview,
        citeUrl: refUrl,
      });
    }
  }
  return refs;
};

const referenceTable = (
  collapseKey: string,
  inputData?: ScannerInput
): Record<string, () => ReactNode> => {
  if (!inputData) {
    return {};
  }

  let list: Event[] | null | undefined;
  const preview = (event: Event, id: string, siblings?: Event[]) => {
    if (siblings && list === undefined) {
      list = eventsForDisplay(siblings, inputData.eventsData) ?? null;
    }
    const events = list ?? eventsForDisplay([event], inputData.eventsData);
    return events === undefined ? (
      <div role="status">This event cannot be previewed.</div>
    ) : (
      <TranscriptView collapseKey={collapseKey} id={id} events={events} />
    );
  };

  if (isMessageInput(inputData)) {
    if (!inputData.input.id) {
      return {};
    }
    return {
      [inputData.input.id]: () => {
        return (
          <ChatView
            id={`ref-preview-${inputData.input.id}`}
            messages={[inputData.input]}
            tools={{ collapseToolMessages: false }}
          />
        );
      },
    };
  } else if (isMessagesInput(inputData)) {
    return inputData.input.reduce<Record<string, () => ReactNode>>(
      (acc, msg) => {
        if (msg.id) {
          acc[msg.id] = () => {
            return (
              <ChatView
                id={`ref-preview-${msg.id}`}
                messages={[msg]}
                tools={{ collapseToolMessages: false }}
              />
            );
          };
        }
        return acc;
      },
      {}
    );
  } else if (isEventInput(inputData)) {
    if (!inputData.input.uuid) {
      return {};
    }

    return {
      [inputData.input.uuid]: () =>
        preview(inputData.input, "input-event-preview"),
    };
  } else if (isEventsInput(inputData)) {
    return inputData.input.reduce<Record<string, () => ReactNode>>(
      (acc, event, index) => {
        if (event.uuid) {
          acc[event.uuid] = () =>
            preview(event, `input-event-preview-${index}`, inputData.input);
        }
        return acc;
      },
      {}
    );
  } else if (isTranscriptInput(inputData)) {
    const eventRefs = inputData.input.events.reduce<
      Record<string, () => ReactNode>
    >((acc, event) => {
      if (event.uuid) {
        acc[event.uuid] = () => preview(event, "input-event-preview");
      }
      return acc;
    }, {});

    const messageRefs = inputData.input.messages.reduce<
      Record<string, () => ReactNode>
    >((acc, msg) => {
      if (msg.id) {
        acc[msg.id] = () => {
          return (
            <ChatView
              id={`ref-preview-${msg.id}`}
              messages={[msg]}
              tools={{ collapseToolMessages: false }}
            />
          );
        };
      }
      return acc;
    }, {});
    return { ...eventRefs, ...messageRefs };
  } else {
    return {};
  }
};

// =============================================================================
// Inline transcript preview component (replaces the old TranscriptView wrapper)
// =============================================================================

const TranscriptView: FC<{
  id: string;
  collapseKey: string;
  events: Event[];
}> = ({ id, collapseKey, events }) => {
  const { eventNodes, defaultCollapsedIds } = useEventNodes(events, false);
  const collapsedEvents = useStore((state) => state.transcriptCollapsedEvents);
  const setTranscriptCollapsedEvent = useStore(
    (state) => state.setTranscriptCollapsedEvent
  );

  const scope = collapseScopes(collapseKey).transcript;
  const collapsedTranscript = collapsedEvents[scope];

  const onCollapseTranscript = useCallback(
    (nodeId: string, collapsed: boolean) => {
      setTranscriptCollapsedEvent(scope, nodeId, collapsed);
    },
    [setTranscriptCollapsedEvent, scope]
  );

  return (
    // The virtual rows are absolutely positioned, so the popover needs a width.
    <div style={{ width: "min(36rem, 80vw)" }}>
      <TranscriptViewNodes
        id={id}
        eventNodes={eventNodes}
        defaultCollapsedIds={defaultCollapsedIds}
        collapsedTranscript={collapsedTranscript}
        onCollapseTranscript={onCollapseTranscript}
        keyboardNavDisabled={true}
      />
    </div>
  );
};
