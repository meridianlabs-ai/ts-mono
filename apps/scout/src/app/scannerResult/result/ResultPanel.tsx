import clsx from "clsx";
import { FC } from "react";

import { NoContentsPanel } from "@tsmono/react/components";

import type { ScanDetailState } from "../../server/useScanDataframeDetail";
import { ScanResultData } from "../../types";

import { InputNotice } from "./InputNotice";
import { ResultBody } from "./ResultBody";
import styles from "./ResultPanel.module.css";
import { ResultSidebar } from "./ResultSidebar";

interface ResultPanelProps {
  /** Names the result's input transcript for its collapse choices. */
  inputCollapseKey: string;
  resultData: ScanResultData;
  detail: ScanDetailState;
}

export const ResultPanel: FC<ResultPanelProps> = ({
  inputCollapseKey,
  resultData,
  detail,
}) => (
  <div className={clsx(styles.container, "text-size-base")}>
    <ResultSidebar inputData={detail.data?.input} resultData={resultData} />
    {detail.error ? (
      <InputNotice
        loadError={detail.error}
        transcriptId={
          detail.data?.inputStorage === "reference"
            ? resultData.transcriptId
            : undefined
        }
      />
    ) : !resultData.uuid ? (
      <NoContentsPanel text="No input for this result" />
    ) : detail.loading ? (
      <NoContentsPanel text="Loading input" busy />
    ) : (
      <ResultBody
        inputCollapseKey={inputCollapseKey}
        resultData={resultData}
        inputData={detail.data.input}
        inputStorage={detail.data.inputStorage}
        inputError={detail.data.inputError}
      />
    )}
  </div>
);
