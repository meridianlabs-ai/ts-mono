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
  `The server keeps only the most recent ${whats}, of all sessions together.`;

/**
 * Said on the page of a session or a sample that has had more rows than the
 * server still holds: "Latest 50 of this session's 58 calls". The total is
 * left out where it isn't `exact`. Nothing where the server holds them all.
 */
export const latestOfOwn = (
  held: number,
  total: number,
  owner: "session" | "sample",
  one: "sample" | "call",
  exact = true
): Tally | undefined => {
  if (total <= held) return undefined;
  const whats = `${one}s`;
  return {
    text: exact
      ? `Latest ${formatCount(held)} of this ${owner}'s ${plural(total, one)}`
      : `Latest ${formatCount(held)} of this ${owner}'s ${whats}`,
    tip: TOGETHER(whats),
  };
};
