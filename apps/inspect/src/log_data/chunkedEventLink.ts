import { skipToken } from "@tanstack/react-query";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, data } from "@tsmono/util";

import { SampleHandle } from "../app/types";

import { type ChunkedSample } from "./chunked";
import { kSampleGcTimeMs } from "./sampleQuery";

const kNoLink = data(undefined);

/**
 * Where an `?event=` link lands in a chunked sample's transcript: the event's
 * ordinal, `null` when the sample has no event or span with that id,
 * `undefined` when there is no link to resolve. A link can name a span, as
 * agent-card results do, and lands on its begin event. Loading covers the one
 * lazy read of the sample's event uuids.
 */
export const useChunkedEventOrdinal = (
  handle: SampleHandle | undefined,
  chunked: ChunkedSample | undefined,
  eventId: string | null
): AsyncData<number | null | undefined> => {
  const linked =
    handle !== undefined && chunked !== undefined && eventId !== null;
  const ordinal = useAsyncDataFromQuery({
    // Keyed as useMessageRows is: the reader is a pure function of the handle.
    queryKey: [
      "log_data",
      "chunked-event-ordinal",
      handle?.logFile ?? null,
      handle?.id ?? null,
      handle?.epoch ?? null,
      eventId,
    ],
    queryFn: linked
      ? async (): Promise<number | null> =>
          chunked.skeleton.spans.find((span) => span.id === eventId)?.begin ??
          (await chunked.uuidToOrdinal(eventId)) ??
          null
      : skipToken,
    gcTime: kSampleGcTimeMs,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return linked ? ordinal : kNoLink;
};
