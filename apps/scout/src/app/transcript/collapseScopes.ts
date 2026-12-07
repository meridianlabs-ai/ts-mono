import {
  kTranscriptCollapseScope,
  kTranscriptOutlineCollapseScope,
} from "@tsmono/inspect-components/transcript";

// Not "transcript:": maps the old collapse-all effect saved under that key
// would otherwise read as choices.
const kStandaloneTranscriptKey = "standalone:";

// Collapse choices are kept per transcript view: events without a uuid get
// positional ids, which repeat from one transcript to the next.
export const collapseScopes = (key: string) => ({
  transcript: `${kTranscriptCollapseScope}:${key}`,
  outline: `${kTranscriptOutlineCollapseScope}:${key}`,
});

// A standalone transcript. Collapse-all is one mode across all of them.
export const transcriptCollapseKey = (
  transcriptsDir: string | undefined,
  transcriptId: string
) => `${kStandaloneTranscriptKey}${transcriptsDir}:${transcriptId}`;

// The event-list scopes of every standalone transcript start with this.
export const kStandaloneTranscriptScopePrefix = collapseScopes(
  kStandaloneTranscriptKey
).transcript;

// A result within its scan. Result ids alone can repeat across scans.
export const resultCollapseKey = (
  scanLocation: string,
  resultId: string,
  view: "input" | "scan"
) => `result:${scanLocation}:${resultId}:${view}`;
