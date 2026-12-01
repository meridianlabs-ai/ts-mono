import { skipToken } from "@tanstack/react-query";

import { useAsyncDataFromQuery } from "@tsmono/react/hooks";
import { AsyncData, data } from "@tsmono/util";

import { SampleHandle } from "../app/types";

import { type ChunkedSample } from "./chunked";
import { kSampleGcTimeMs } from "./sampleQuery";

const kNoLink = data(undefined);

/**
 * Where an `?event=` link lands in a chunked sample's transcript: the event's
 * ordinal, `null` when the sample has no event with that uuid, `undefined`
 * when there is no link to resolve. Loading covers the one lazy read of the
 * sample's event uuids.
 */
export const useChunkedEventOrdinal = (
  handle: SampleHandle | undefined,
  chunked: ChunkedSample | undefined,
  eventId: string | null
): AsyncData<number | null | undefined> => {
  const linked = chunked !== undefined && eventId !== null;
  const ordinal = useAsyncDataFromQuery({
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
          (await chunked.uuidToOrdinal(eventId)) ?? null
      : skipToken,
    gcTime: kSampleGcTimeMs,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return linked ? ordinal : kNoLink;
};
