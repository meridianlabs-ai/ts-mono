import { formatCount, plural } from "./calls";

/** A filter's button: its name and how many rows it shows: "reject 2". */
export const countLabel = (name: string, count: number): string =>
  `${name} ${formatCount(count)}`;

/**
 * Said where older rows have made way: "The latest 500 of 1,234 calls. Older
 * ones are in the record log, where the server writes one."
 */
export const heldNote = (
  held: number,
  total: number,
  one: string
): string | undefined =>
  total > held
    ? `The latest ${formatCount(held)} of ${plural(total, one)}. Older ones are in the record log, where the server writes one.`
    : undefined;

/**
 * Said where a filter shows none of the rows held: "No rejects among these
 * calls.", or "No calls." for the filter that shows every row.
 */
export const noneAmong = (kinds: string | null, rows: string): string =>
  kinds === null ? `No ${rows}.` : `No ${kinds} among these ${rows}.`;
