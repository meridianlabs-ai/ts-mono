import { skipToken, useQuery } from "@tanstack/react-query";

import { AsyncData, loading } from "@tsmono/util";

import { ScanResultDetail } from "../../api/api";
import { useApi } from "../../state/store";

import { ScanDataframeDetailParams, scanDataframeDetailQuery } from "./queries";

// A failed refresh can leave both a transport error and this row's scan events.
export type ScanDetailState =
  | AsyncData<ScanResultDetail>
  | { loading: false; data: ScanResultDetail; error: Error };

export const useScanDataframeDetail = (
  params: ScanDataframeDetailParams | typeof skipToken
): ScanDetailState => {
  const api = useApi();
  const query = useQuery(scanDataframeDetailQuery(api, params));
  if (query.isPending) return loading;
  if (query.isError)
    return { loading: false, data: query.data, error: query.error };
  return { loading: false, data: query.data };
};
