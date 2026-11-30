import { kSampleMessagesTabId, kSampleTranscriptTabId } from "../../constants";
import type { EvalSampleData } from "../../log_data";
import { useStore } from "../../state/store";
import { useLogOrSampleRouteParams } from "../routing/routeParams";

// The store holds only a tab the user clicked, so a sample's own default
// never carries over to the next sample.
export const useSampleTab = (sampleData: EvalSampleData): string => {
  const { sampleTabId } = useLogOrSampleRouteParams();
  const clickedTab = useStore((state) => state.app.tabs.clickedSample);
  // Chunked samples carry an empty shell `events` array but window their
  // transcript separately.
  const hasNoTranscript =
    sampleData.sample !== undefined &&
    sampleData.sample.events.length < 1 &&
    sampleData.chunked === undefined;
  return (
    sampleTabId ||
    clickedTab ||
    (hasNoTranscript ? kSampleMessagesTabId : kSampleTranscriptTabId)
  );
};
