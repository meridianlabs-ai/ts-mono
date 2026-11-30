import { hasEventTimestamps } from "@tsmono/inspect-components/sample-activity";

import {
  kSampleActivityTabId,
  kSampleCommunicationTabId,
  kSampleInfoTabId,
  kSampleMessagesTabId,
  kSampleSentinelsTabId,
  kSampleTranscriptTabId,
  sampleTabAlias,
} from "../../constants";
import type { EvalSampleData } from "../../log_data";
import { useLogOrSampleRouteParams } from "../routing/routeParams";

import { hasCommunicationEvents } from "./communication/communicationEntries";

// Every tab click navigates, so the URL is the only record of the tab. Not
// storing it keeps one sample's tab or default from carrying into the next.
export const useSampleTabs = (sampleData: EvalSampleData) => {
  const { sampleTabId } = useLogOrSampleRouteParams();
  const { sample } = sampleData;
  // Chunked samples carry an empty shell `events` array but window their
  // transcript separately, which also hides Communication and Activity.
  const events = sample?.events || sampleData.running;
  const hasNoTranscript =
    sample !== undefined &&
    sample.events.length < 1 &&
    sampleData.chunked === undefined;
  // Only samples whose agents communicated (inspect_swarm's swarms) get
  // Communication, only samples a sentinel watched get Sentinels, and old
  // logs whose events lack timestamps get no Activity.
  const hasCommunicationTab = hasCommunicationEvents(events);
  const hasSentinelsTab =
    !!sample?.sentinel_stats && Object.keys(sample.sentinel_stats).length > 0;
  const hasActivityTab = hasEventTimestamps(events);

  const tab = sampleTabAlias(
    sampleTabId ||
      (hasNoTranscript ? kSampleMessagesTabId : kSampleTranscriptTabId)
  );
  // A link to a tab this sample lacks shows the closest one that exists.
  const selectedTab =
    (tab === kSampleCommunicationTabId && !hasCommunicationTab) ||
    (tab === kSampleActivityTabId && !hasActivityTab)
      ? kSampleTranscriptTabId
      : tab === kSampleSentinelsTabId && !hasSentinelsTab
        ? kSampleInfoTabId
        : tab;
  return { selectedTab, hasCommunicationTab, hasSentinelsTab, hasActivityTab };
};
