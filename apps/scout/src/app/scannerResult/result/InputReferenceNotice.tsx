import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { FC } from "react";

import { ExternalLink } from "@tsmono/inspect-components/content";
import { NonIdealState, ToolButton } from "@tsmono/react/components";

import { InputReferenceError } from "../../../api/api";
import { useApi } from "../../../state/store";
import { unresolvedScanDataframeDetails } from "../../server/queries";

interface InputReferenceNoticeProps {
  transcriptId?: string;
  inputError?: InputReferenceError;
}

export const InputReferenceNotice: FC<InputReferenceNoticeProps> = ({
  transcriptId,
  inputError,
}) => {
  const api = useApi();
  const url = transcriptId ? api.inputReferenceUrl?.(transcriptId) : undefined;
  // Hosts can return a root-relative route. ExternalLink requires an absolute URL.
  const href =
    url?.startsWith("/") && !url.startsWith("//")
      ? window.location.origin + url
      : url;
  // Only a source outage is transient; the other reasons recur on a refetch.
  const canRetry = inputError?.reason === "unavailable";
  return (
    <NonIdealState
      title="Input stored by reference"
      description={
        inputError?.message ?? "This server did not resolve the input."
      }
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

export const RetryInput: FC = () => {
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
