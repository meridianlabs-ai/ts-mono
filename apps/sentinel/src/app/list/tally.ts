import { formatCount, plural } from "../overview/calls";

import type { Tally } from "./ListPage";

/**
 * Said where the server has had more rows than it keeps: "Latest 500 of
 * 1,912 calls". Nothing where it holds them all.
 */
export const latestOf = (
  held: number,
  total: number,
  one: string,
  tip: string
): Tally | undefined =>
  total > held
    ? { text: `Latest ${formatCount(held)} of ${plural(total, one)}`, tip }
    : undefined;

const TOGETHER = (whats: string): string =>
  `The server keeps the most recent ${whats} across all sessions. Older ones are in the record log, if the server writes one.`;

const CALLS_TOGETHER =
  "The server keeps the most recent calls across all sessions, and keeps the ones the sentinel rejected or stopped for longer. Others are in the record log, if the server writes one.";

/**
 * Said on the page of a session or a sample that has had more rows than the
 * server still holds: "Latest 4 of this session's 6 samples". Calls are not
 * said to be the latest, "50 of this session's 58 calls": the server holds
 * the calls the sentinel stopped for longer, so an older one can be listed
 * where a later one is not. Nothing where the server holds them all.
 */
export const latestOfOwn = (
  held: number,
  total: number,
  owner: "session" | "sample",
  one: "sample" | "call"
): Tally | undefined => {
  if (total <= held) return undefined;
  const of = `${formatCount(held)} of this ${owner}'s ${plural(total, one)}`;
  return one === "call"
    ? { text: of, tip: CALLS_TOGETHER }
    : { text: `Latest ${of}`, tip: TOGETHER(`${one}s`) };
};
