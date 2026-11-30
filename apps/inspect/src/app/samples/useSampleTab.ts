import {
  kSampleCommunicationTabId,
  kSampleInfoTabId,
  kSampleMessagesTabId,
  kSampleSentinelsTabId,
  kSampleTranscriptTabId,
  sampleTabAlias,
} from "../../constants";
import type { EvalSampleData } from "../../log_data";
import { useStore } from "../../state/store";
import { useLogOrSampleRouteParams } from "../routing/routeParams";

import { hasCommunicationEvents } from "./communication/communicationEntries";

// The tab the sample view shows. The store holds only a tab the user clicked,
// so one sample's default never carries over to the next.
export const useSampleTab = (sampleData: EvalSampleData): string => {
  const { sampleTabId } = useLogOrSampleRouteParams();
  const clickedTab = useStore((state) => state.app.tabs.clickedSample);
  const { sample } = sampleData;
  // Chunked samples carry an empty shell `events` array but window their
  // transcript separately.
  const hasNoTranscript =
    sample !== undefined &&
    sample.events.length < 1 &&
    sampleData.chunked === undefined;
  // A tab clicked on another sample may not exist here, so it doesn't beat
  // Messages on a sample with nothing else to show. A click on this sample
  // is in the URL.
  const tab = sampleTabAlias(
    sampleTabId ||
      (hasNoTranscript
        ? kSampleMessagesTabId
        : clickedTab || kSampleTranscriptTabId)
  );
  // Only samples whose agents communicated (inspect_swarm's swarms) get the
  // Communication tab, and only samples a sentinel watched get Sentinels.
  // A link to either on another sample shows the Transcript or Info.
  if (
    tab === kSampleCommunicationTabId &&
    !hasCommunicationEvents(sample?.events || sampleData.running)
  ) {
    return kSampleTranscriptTabId;
  }
  if (
    tab === kSampleSentinelsTabId &&
    !(sample?.sentinel_stats && Object.keys(sample.sentinel_stats).length > 0)
  ) {
    return kSampleInfoTabId;
  }
  return tab;
};
