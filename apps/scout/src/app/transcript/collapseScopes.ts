import {
  kTranscriptCollapseScope,
  kTranscriptOutlineCollapseScope,
} from "@tsmono/inspect-components/transcript";

// Collapse choices are kept per transcript view: events without a uuid get
// positional ids, which repeat from one transcript to the next.
export const collapseScopes = (key: string) => ({
  transcript: `${kTranscriptCollapseScope}:${key}`,
  outline: `${kTranscriptOutlineCollapseScope}:${key}`,
});

// A result within its scan. Result ids alone can repeat across scans.
export const resultCollapseKey = (
  scanLocation: string,
  resultId: string,
  view: "input" | "scan"
) => `result:${scanLocation}:${resultId}:${view}`;
