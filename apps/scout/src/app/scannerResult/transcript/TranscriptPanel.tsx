import clsx from "clsx";
import { FC, useCallback, useMemo, useRef } from "react";

import type { Event } from "@tsmono/inspect-common/types";
import { TranscriptLayout } from "@tsmono/inspect-components/transcript";

import { useStore } from "../../../state/store";
import { collapseScopes } from "../../transcript/collapseScopes";

import styles from "./TranscriptPanel.module.css";

interface TranscriptPanelProps {
  id: string;
  /** Names the transcript whose collapse choices this panel keeps. */
  collapseKey: string;
  events: Event[];
}

/**
 * Lightweight transcript panel for scanner results.
 *
 * Uses `TranscriptLayout` without outline or swimlanes — the scanner context
 * only needs a flat event list. The root "scan" span is stripped at the event
 * level so the layout sees only the inner events.
 */
export const TranscriptPanel: FC<TranscriptPanelProps> = ({
  id,
  collapseKey,
  events: rawEvents,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Strip the root scan span wrapper at the flat event level.
  // If the first event is span_begin and the last is span_end, they are the
  // scanner's own bookend — remove them so TranscriptLayout sees only inner events.
  const events = useMemo(() => {
    const first = rawEvents[0];
    const last = rawEvents[rawEvents.length - 1];
    if (
      first &&
      last &&
      first.event === "span_begin" &&
      last.event === "span_end"
    ) {
      return rawEvents.slice(1, -1);
    }
    return rawEvents;
  }, [rawEvents]);

  const scope = collapseScopes(collapseKey).transcript;
  const collapsedEvents = useStore((state) => state.transcriptCollapsedEvents);
  const setTranscriptCollapsedEvent = useStore(
    (state) => state.setTranscriptCollapsedEvent
  );
  const setTranscriptCollapsedEvents = useStore(
    (state) => state.setTranscriptCollapsedEvents
  );

  const onCollapseTranscript = useCallback(
    (nodeId: string, collapsed: boolean) => {
      setTranscriptCollapsedEvent(scope, nodeId, collapsed);
    },
    [setTranscriptCollapsedEvent, scope]
  );

  const onSetTranscriptCollapsed = useCallback(
    (ids: Record<string, boolean>) => {
      setTranscriptCollapsedEvents(scope, ids);
    },
    [setTranscriptCollapsedEvents, scope]
  );

  return (
    <div ref={scrollRef} className={clsx(styles.container)}>
      <TranscriptLayout
        events={events}
        scrollRef={scrollRef}
        listId={id}
        eventNodeContext={{ transcriptKey: collapseKey }}
        timeline={{ showSwimlanes: false }}
        collapseState={{
          transcript: collapsedEvents[scope],
          onCollapseTranscript,
          onSetTranscriptCollapsed,
        }}
      />
    </div>
  );
};
