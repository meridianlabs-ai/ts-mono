import clsx from "clsx";
import { ReactNode, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import {
  ContentTrustProvider,
  JSONPanel,
  SegmentedControl,
  TabPanel,
  TabSet,
} from "@tsmono/react/components";

import { GRID_STATE_NAME } from "../../state/dataframeState";
import { useStore } from "../../state/store";
import { Status } from "../../types/api-types";
import { useSelectedScanDataframe } from "../hooks/useSelectedScanDataframe";
import { useSelectedScanner } from "../hooks/useSelectedScanner";
import { useVisibleScannerResults } from "../hooks/useVisibleScannerResults";
import { releaseClickFocus } from "../utils/clickFocus";

import { ScanInfo } from "./info/ScanInfo";
import { DataframeGridApiProvider } from "./scanners/dataframe/DataframeGridApiContext";
import { ScannerDataframeClearFiltersButton } from "./scanners/dataframe/ScannerDataframeClearFiltersButton";
import { ScannerDataframeColumnsPopover } from "./scanners/dataframe/ScannerDataframeColumnsPopover";
import {
  ScannerDataframeCopyCSVButton,
  ScannerDataframeDownloadCSVButton,
} from "./scanners/dataframe/ScannerDataframeCSVButtons";
import { ScannerDataframeFilterColumnsButton } from "./scanners/dataframe/ScannerDataframeFilterColumnsButton";
import { ScannerDataframeWrapTextButton } from "./scanners/dataframe/ScannerDataframeWrapTextButton";
import { ScannerResultsFilter } from "./scanners/results/ScannerResultsFilter";
import {
  resultGroupOptions,
  ScannerResultsGroup,
} from "./scanners/results/ScannerResultsGroup";
import { ScannerResultsSearch } from "./scanners/results/ScannerResultsSearch";
import { ScannerPanel } from "./scanners/ScannerPanel";
import styles from "./ScanPanelBody.module.css";

const kTabIdScans = "scan-detail-tabs-results";
const kTabIdInfo = "scan-detail-tabs-info";
const kTabIdJson = "scan-detail-tabs-json";

export const kSegmentList = "list";
export const kSegmentDataframe = "dataframe";

export const ScanPanelBody: React.FC<{ selectedScan: Status }> = ({
  selectedScan,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const selectedTab =
    tabParam === kTabIdInfo || tabParam === kTabIdJson ? tabParam : kTabIdScans;

  const chooseColumnnsRef = useRef<HTMLButtonElement | null>(null);
  const [buttonElement, setButtonElement] = useState<HTMLButtonElement | null>(
    null
  );

  const gridFilter = useStore(
    (state) =>
      Object.keys(state.gridStates[GRID_STATE_NAME]?.columnFilters ?? {})
        .length > 0
  );

  // Use a callback ref to capture the button element and trigger re-renders
  const buttonRefCallback = (element: HTMLButtonElement | null) => {
    chooseColumnnsRef.current = element;
    setButtonElement(element);
  };

  const handleTabChange = (tabId: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", tabId);
        return next;
      },
      { replace: true }
    );
  };

  const selectedResultsView =
    useStore((state) => state.selectedResultsView) || kSegmentList;

  const { data: scanner } = useSelectedScanner();
  // Derived once for the list, its count and its grouping options. The Info
  // and JSON tabs don't load the results table at all.
  const { data: columnTable } = useSelectedScanDataframe(
    selectedTab === kTabIdScans
  );
  const visibleResults = useVisibleScannerResults(
    selectedResultsView === kSegmentList ? columnTable : undefined,
    selectedScan.complete
  );
  const setSelectedResultsView = useStore(
    (state) => state.setSelectedResultsView
  );

  const tools: ReactNode[] = [];
  if (selectedTab === kTabIdScans) {
    if (selectedResultsView === kSegmentList) {
      tools.push(<ScannerResultsSearch key={"scan-results-search"} />);
    }

    if (selectedResultsView === kSegmentList) {
      tools.push(<ScannerResultsFilter key={"scan-results-filtering"} />);
    }

    if (selectedResultsView === kSegmentDataframe) {
      tools.push(
        <ScannerDataframeCopyCSVButton key="scan-dataframe-copy-csv" />
      );
      tools.push(
        <ScannerDataframeDownloadCSVButton
          key="scan-dataframe-download-csv"
          scanner={scanner}
        />
      );
      tools.push(
        <ScannerDataframeWrapTextButton key="scan-dataframe-wrap-text" />
      );
    }

    if (selectedResultsView === kSegmentDataframe) {
      tools.push(
        <ScannerDataframeFilterColumnsButton
          key="scan-dataframe-filter-columns"
          ref={buttonRefCallback}
        />
      );
    }

    if (selectedResultsView === kSegmentDataframe && gridFilter) {
      tools.push(
        <ScannerDataframeClearFiltersButton key="scan-dataframe-clear-filters" />
      );
    }

    if (selectedResultsView === kSegmentList) {
      tools.push(
        <ScannerResultsGroup
          key={"scan-results-grouping"}
          options={resultGroupOptions(visibleResults)}
        />
      );
    }

    tools.push(
      <SegmentedControl
        key={"scan-results-view-segmented-control"}
        selectedId={selectedResultsView}
        segments={[
          {
            id: kSegmentList,
            label: kSegmentList,
            icon: "file",
          },
          {
            icon: "samples",
            id: kSegmentDataframe,
            label: kSegmentDataframe,
          },
        ]}
        onSegmentChange={(segmentId, _index, e) => {
          setSelectedResultsView(segmentId);
          releaseClickFocus(e);
        }}
      />
    );
  }

  return (
    <DataframeGridApiProvider>
      <TabSet
        id={"scan-detail-tabs"}
        type="pills"
        tabPanelsClassName={clsx(styles.tabSet)}
        tabControlsClassName={clsx(styles.tabControl)}
        className={clsx(styles.tabs)}
        tools={tools}
      >
        <TabPanel
          id={kTabIdScans}
          selected={selectedTab === kTabIdScans}
          title="Results"
          onSelected={(e) => {
            handleTabChange(kTabIdScans);
            releaseClickFocus(e);
          }}
        >
          <ScannerPanel
            selectedScan={selectedScan}
            visibleResults={visibleResults}
          />
        </TabPanel>

        <TabPanel
          id={kTabIdInfo}
          selected={selectedTab === kTabIdInfo}
          title="Info"
          onSelected={(e) => {
            handleTabChange(kTabIdInfo);
            releaseClickFocus(e);
          }}
        >
          <ScanInfo selectedScan={selectedScan} />
        </TabPanel>
        <TabPanel
          id={kTabIdJson}
          selected={selectedTab === kTabIdJson}
          title="JSON"
          onSelected={(e) => {
            handleTabChange(kTabIdJson);
            releaseClickFocus(e);
          }}
          scrollable={true}
        >
          {/* Scan status is application data; JSON strings can't render as markdown or media. */}
          <ContentTrustProvider value="trusted">
            <JSONPanel
              id="task-json-contents"
              data={selectedScan}
              simple={true}
            />
          </ContentTrustProvider>
        </TabPanel>
      </TabSet>
      {selectedResultsView === kSegmentDataframe && buttonElement && (
        <ScannerDataframeColumnsPopover positionEl={buttonElement} />
      )}
    </DataframeGridApiProvider>
  );
};
