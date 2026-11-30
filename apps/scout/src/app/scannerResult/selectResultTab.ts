export const kTabIdResult = "Result";
export const kTabIdError = "Error";
export const kTabIdInput = "Input";
export const kTabIdInfo = "Info";
export const kTabIdJson = "JSON";
export const kTabIdTranscript = "transcript";
export const kTabIdMetadata = "Metadata";

// A message or event link opens Result, overriding ?tab.
export const selectResultTab = (
  searchParams: URLSearchParams,
  available: readonly string[],
  defaultTab: string
): string => {
  const requested =
    searchParams.get("message") || searchParams.get("event")
      ? kTabIdResult
      : searchParams.get("tab");
  return requested && available.includes(requested) ? requested : defaultTab;
};
