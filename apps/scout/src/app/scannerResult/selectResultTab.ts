export const kTabIdResult = "Result";
export const kTabIdError = "Error";
export const kTabIdInput = "Input";
export const kTabIdInfo = "Info";
export const kTabIdJson = "JSON";
export const kTabIdTranscript = "transcript";
export const kTabIdMetadata = "Metadata";

const kUrlSelectableTabs = [
  kTabIdResult,
  kTabIdError,
  kTabIdInput,
  kTabIdInfo,
  kTabIdJson,
  kTabIdTranscript,
  kTabIdMetadata,
];

// Deep-link params (message/event) imply the Result tab and win over an
// explicit ?tab; an unknown ?tab shows the default. A result has either a
// Result or an Error tab, so asking for one shows whichever it has.
export const selectResultTab = (
  searchParams: URLSearchParams,
  hasError: boolean
): string => {
  const requested =
    searchParams.get("message") || searchParams.get("event")
      ? kTabIdResult
      : searchParams.get("tab");
  const tab =
    requested && kUrlSelectableTabs.includes(requested)
      ? requested
      : kTabIdResult;
  if (tab === kTabIdResult || tab === kTabIdError) {
    return hasError ? kTabIdError : kTabIdResult;
  }
  return tab;
};
