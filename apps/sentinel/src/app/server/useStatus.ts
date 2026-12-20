import { useQuery } from "@tanstack/react-query";

import { useApi } from "../../state/api";
import type { UiStatus } from "../../types/api-types";

import { statusOptions } from "./queries";

export interface Polled<T> {
  data: T | undefined;
  error: Error | null;
  updatedAt: number;
}

// Unlike useAsyncDataFromQuery, this keeps the last data when a refetch fails.
export const useStatus = (): Polled<UiStatus> => {
  const { data, error, dataUpdatedAt } = useQuery(statusOptions(useApi()));
  return { data, error, updatedAt: dataUpdatedAt };
};
