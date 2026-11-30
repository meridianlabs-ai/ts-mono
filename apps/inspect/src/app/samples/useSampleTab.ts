import { kSampleMessagesTabId, kSampleTranscriptTabId } from "../../constants";
import { useSelectedEvalSampleData } from "../../state/hooks";
import { useStore } from "../../state/store";
import { useLogOrSampleRouteParams } from "../routing/routeParams";

// The store holds only a tab the user picked, so a sample's own default
// never carries over to the next sample.
export const useSampleTab = (): string => {
  const { sampleTabId } = useLogOrSampleRouteParams();
  const pickedTab = useStore((state) => state.app.tabs.sample);
  const sampleData = useSelectedEvalSampleData();
  // Chunked samples carry an empty shell `events` array but window their
  // transcript separately.
  const hasNoTranscript =
    sampleData.sample !== undefined &&
    sampleData.sample.events.length < 1 &&
    sampleData.chunked === undefined;
  return (
    sampleTabId ||
    pickedTab ||
    (hasNoTranscript ? kSampleMessagesTabId : kSampleTranscriptTabId)
  );
};
