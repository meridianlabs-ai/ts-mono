import type { Tally } from "../list/ListPage";
import { latestOf } from "../list/tally";

/**
 * Said where older rows have made way: "Latest 500 of 1,234 calls", with
 * where the older ones are in a hover tip.
 */
export const heldTally = (
  held: number,
  total: number,
  one: string
): Tally | undefined =>
  latestOf(
    held,
    total,
    one,
    `The server keeps only the most recent ${one}s. Older ones are in the record log, where the server writes one.`
  );
