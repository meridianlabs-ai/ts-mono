import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { FC } from "react";

import { ExternalLink } from "@tsmono/inspect-components/content";
import { NonIdealState, ToolButton } from "@tsmono/react/components";
import { ApiError, isRetryableHttpStatus } from "@tsmono/util";

import { InputReferenceError } from "../../../api/api";
import { useApi } from "../../../state/store";
import { unresolvedScanDataframeDetails } from "../../server/queries";

import styles from "./InputNotice.module.css";

interface InputNoticeProps {
  transcriptId?: string;
  error?: Error | InputReferenceError;
}

export const InputNotice: FC<InputNoticeProps> = ({ transcriptId, error }) => {
  const api = useApi();
  const url = transcriptId ? api.inputReferenceUrl?.(transcriptId) : undefined;
  // Hosts can return a root-relative route. ExternalLink requires an absolute URL.
  const href =
    url?.startsWith("/") && !url.startsWith("//")
      ? window.location.origin + url
      : url;
  const loadFailed = error instanceof Error;
  const canRetry = loadFailed
    ? !(error instanceof ApiError) || isRetryableHttpStatus(error.status)
    : error?.reason === "unavailable";
  return (
    <NonIdealState
      className={styles.notice}
      icon={loadFailed ? "error" : undefined}
      title={loadFailed ? "Error Loading Input" : "Input stored by reference"}
      description={error?.message ?? "This server did not resolve the input."}
      action={
        canRetry || href ? (
          <>
            {canRetry && <RetryInput />}{" "}
            {href && <ExternalLink href={href}>Open sample</ExternalLink>}
          </>
        ) : undefined
      }
    />
  );
};

const RetryInput: FC = () => {
  const queryClient = useQueryClient();
  const retrying = useIsFetching(unresolvedScanDataframeDetails) > 0;
  return (
    <ToolButton
      label={retrying ? "Retrying…" : "Retry"}
      disabled={retrying}
      onClick={() => {
        queryClient
          .refetchQueries(unresolvedScanDataframeDetails)
          .catch(console.error);
      }}
    />
  );
};
