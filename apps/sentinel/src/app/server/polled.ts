import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { useApi } from "../../state/api";
import type { UiInFlight, UiStatus } from "../../types/api-types";

import { useLive } from "./live";
import { inFlightOptions, isPolled, statusOptions } from "./queries";

export interface Polled<T> {
  data: T | undefined;
  /** The last fetch failed; `data`, if any, is from before it. */
  failing: boolean;
}

interface QueryTimes {
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}

// react-query clears `error` when a refetch starts with no data, but keeps
// when it last failed, so this holds until a fetch succeeds.
const isFailing = (state: QueryTimes): boolean =>
  state.errorUpdatedAt > state.dataUpdatedAt;

export const useStatus = (live: boolean): Polled<UiStatus> => {
  const query = useQuery(statusOptions(useApi(), live));
  return { data: query.data, failing: isFailing(query) };
};

export const useInFlight = (): Polled<UiInFlight> => {
  const query = useQuery(inFlightOptions(useApi(), useLive()));
  return { data: query.data, failing: isFailing(query) };
};

/** Refetches, at once, every polled query on screen. */
export const useRefetchPolled = (): (() => void) => {
  const client = useQueryClient();
  return () => {
    // A failed refetch lands in its query's error; this never rejects.
    client
      .refetchQueries({ predicate: isPolled, type: "active" })
      .catch(() => undefined);
  };
};

export type PollFailure = "unreachable" | "failed" | null;

export interface PollHealth {
  /** When the oldest data on screen was fetched, if any has been. */
  updatedAt: number | undefined;
  /** The status failing means the server can't be reached; any other
   * polled query failing means only that its data could not be read. */
  failure: PollFailure;
}

/** How fresh the polled data on screen is, across the shell and the page. */
export const usePollHealth = (): PollHealth => {
  const cache = useQueryClient().getQueryCache();
  const onScreen = () =>
    cache.findAll({
      predicate: (query) => isPolled(query) && query.getObserversCount() > 0,
    });
  const subscribe = (onChange: () => void) => cache.subscribe(onChange);

  const updatedAt = useSyncExternalStore(subscribe, () => {
    const times = onScreen()
      .map((query) => query.state.dataUpdatedAt)
      .filter((at) => at > 0);
    return times.length > 0 ? Math.min(...times) : undefined;
  });
  const failure = useSyncExternalStore(subscribe, (): PollFailure => {
    const failing = onScreen().filter((query) => isFailing(query.state));
    if (failing.some((query) => query.queryKey[0] === "status")) {
      return "unreachable";
    }
    return failing.length > 0 ? "failed" : null;
  });
  return { updatedAt, failure };
};
