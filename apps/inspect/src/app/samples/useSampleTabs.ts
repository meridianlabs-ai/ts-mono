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

  const tabs = { hasCommunicationTab, hasSentinelsTab, hasActivityTab };
  return {
    selectedTab: selectSampleTab(sampleTabId, hasNoTranscript, tabs),
    ...tabs,
  };
};

export const selectSampleTab = (
  urlTab: string | undefined,
  hasNoTranscript: boolean,
  tabs: {
    hasCommunicationTab: boolean;
    hasSentinelsTab: boolean;
    hasActivityTab: boolean;
  }
): string => {
  const tab = sampleTabAlias(
    urlTab || (hasNoTranscript ? kSampleMessagesTabId : kSampleTranscriptTabId)
  );
  // A link to one of these tabs on a sample without it shows the closest tab
  // that exists. Error, Retries and Terminals have no fallback yet.
  if (
    (tab === kSampleCommunicationTabId && !tabs.hasCommunicationTab) ||
    (tab === kSampleActivityTabId && !tabs.hasActivityTab)
  ) {
    return kSampleTranscriptTabId;
  }
  if (tab === kSampleSentinelsTabId && !tabs.hasSentinelsTab) {
    return kSampleInfoTabId;
  }
  return tab;
};
