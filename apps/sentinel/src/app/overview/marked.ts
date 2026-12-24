import { formatCount, plural } from "./calls";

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
