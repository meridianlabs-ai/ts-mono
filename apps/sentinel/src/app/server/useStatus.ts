import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useApi } from "../../state/api";
import type { UiStatus } from "../../types/api-types";

import { statusOptions } from "./queries";

export interface Polled<T> {
  data: T | undefined;
  error: Error | null;
  updatedAt: number;
  refetch: () => void;
}

interface HeldError {
  error: Error;
  at: number;
}

// Unlike useAsyncDataFromQuery, this keeps the last data when a refetch fails,
// and holds the last error until a fetch succeeds. react-query clears `error`
// when a refetch starts with no data, which would flash the loading state.
export const useStatus = (live: boolean): Polled<UiStatus> => {
  const query = useQuery(statusOptions(useApi(), live));
  const [held, setHeld] = useState<HeldError | null>(null);
  if (query.error && held?.error !== query.error) {
    setHeld({ error: query.error, at: query.errorUpdatedAt });
  }
  const error = held && held.at > query.dataUpdatedAt ? held.error : null;
  const refetch = (): void => {
    // A failed refetch lands in the query's error; the promise never rejects.
    query.refetch().catch(() => undefined);
  };
  return { data: query.data, error, updatedAt: query.dataUpdatedAt, refetch };
};
