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
  loadError?: Error;
  error?: InputReferenceError;
  displayUnavailable?: boolean;
}

function noticeContent({
  loadError,
  error,
  displayUnavailable,
}: InputNoticeProps) {
  if (displayUnavailable)
    return {
      title: "Input events unavailable for display",
      description:
        "The model history is incomplete or exceeds the viewer’s display limit.",
      canRetry: false,
    };
  if (loadError !== undefined)
    return {
      title: "Error Loading Input",
      description: loadError.message,
      canRetry:
        !(loadError instanceof ApiError) ||
        isRetryableHttpStatus(loadError.status),
    };
  return {
    title: "Input stored by reference",
    description: error?.message ?? "This server did not resolve the input.",
    canRetry: error?.reason === "unavailable",
  };
}

export const InputNotice: FC<InputNoticeProps> = (props) => {
  const { transcriptId, loadError } = props;
  const { title, description, canRetry } = noticeContent(props);
  const api = useApi();
  const url = transcriptId ? api.inputReferenceUrl?.(transcriptId) : undefined;
  // Hosts can return a root-relative route. ExternalLink requires an absolute URL.
  const href =
    url?.startsWith("/") && !url.startsWith("//")
      ? window.location.origin + url
      : url;
  return (
    <NonIdealState
      className={styles.notice}
      icon={loadError ? "error" : undefined}
      title={title}
      description={description}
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
