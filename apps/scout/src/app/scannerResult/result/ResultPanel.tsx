import clsx from "clsx";
import { FC } from "react";

import { NoContentsPanel, NonIdealState } from "@tsmono/react/components";
import { ApiError, AsyncData, isRetryableHttpStatus } from "@tsmono/util";

import { ScanResultDetail } from "../../../api/api";
import { ScanResultData } from "../../types";

import { RetryInput } from "./InputReferenceNotice";
import { ResultBody } from "./ResultBody";
import styles from "./ResultPanel.module.css";
import { ResultSidebar } from "./ResultSidebar";

interface ResultPanelProps {
  /** Names the result's input transcript for its collapse choices. */
  inputCollapseKey: string;
  resultData: ScanResultData;
  detail: AsyncData<ScanResultDetail>;
}

export const ResultPanel: FC<ResultPanelProps> = ({
  inputCollapseKey,
  resultData,
  detail,
}) => (
  <div className={clsx(styles.container, "text-size-base")}>
    <ResultSidebar inputData={detail.data?.input} resultData={resultData} />
    {detail.error ? (
      <NonIdealState
        icon="error"
        title="Error Loading Input"
        description={detail.error.message}
        action={
          detail.error instanceof ApiError &&
          !isRetryableHttpStatus(detail.error.status) ? undefined : (
            <RetryInput />
          )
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
