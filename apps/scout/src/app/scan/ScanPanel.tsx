import clsx from "clsx";
import React from "react";

import { ErrorPanel, LoadingBar } from "@tsmono/react/components";
import { useDocumentTitle } from "@tsmono/react/hooks";

import { useScannerParam } from "../../router/useScannerParam";
import { ScansNavbar } from "../components/ScansNavbar";
import { useSelectedScan } from "../hooks/useSelectedScan";
import { useAppConfig } from "../server/useAppConfig";
import { getScanDisplayName } from "../utils/scan";
import { useScansDir } from "../utils/useScansDir";

import styles from "./ScanPanel.module.css";
import { ScanPanelBody } from "./ScanPanelBody";
import { ScanPanelTitle } from "./ScanPanelTitle";

export const ScanPanel: React.FC = () => {
  const config = useAppConfig();
  const scansDir = config.scans.dir;
  const { displayScansDir, resolvedScansDirSource, setScansDir } =
    useScansDir(true);
  // Load server data
  const { loading, data: selectedScan, error } = useSelectedScan();

  // Set document title with scan location
  useDocumentTitle(getScanDisplayName(selectedScan, scansDir), "Scans");

  useScannerParam();
  return (
    <div className={clsx(styles.root)}>
      <ScansNavbar
        scansDir={displayScansDir}
        scansDirSource={resolvedScansDirSource}
        setScansDir={setScansDir}
      />
      <LoadingBar loading={!!loading} />
      {error && <ErrorPanel title="Error Loading Scan" error={error} />}
      {!error && selectedScan && (
        <>
          <ScanPanelTitle resultsDir={scansDir} selectedScan={selectedScan} />
          <ScanPanelBody selectedScan={selectedScan} />
        </>
      )}
    </div>
  );
};
