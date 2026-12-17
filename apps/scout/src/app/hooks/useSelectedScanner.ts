import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { useMapAsyncData } from "@tsmono/react/hooks";
import { AsyncData, data } from "@tsmono/util";

import { getScannerParam } from "../../router/url";
import { Status } from "../../types/api-types";

import { useSelectedScan } from "./useSelectedScan";

export const useSelectedScanner = (): AsyncData<string> => {
  const [searchParams] = useSearchParams();
  const selectedScanner = getScannerParam(searchParams);
  // TODO: This is a little bogus since we really don't need to do the server fetch
  // if we found the selectedScanner in the URL. Alas, the rules of hooks.
  const defaultScanner = useMapAsyncData(
    useSelectedScan(),
    _get_default_scanner
  );

  const selectedScannerAsyncData = useMemo(
    () => (selectedScanner ? data(selectedScanner) : undefined),
    [selectedScanner]
  );

  return selectedScannerAsyncData ?? defaultScanner;
};

const _get_default_scanner = (s: Status): string => {
  const result = Object.keys(s.summary.scanners)[0];
  if (!result) {
    throw new Error("Scan must have a scanner");
  }
  return result;
};
