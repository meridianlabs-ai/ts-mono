import type { SortingState } from "@tanstack/react-table";
import type { ReactNode } from "react";

import {
  isCompoundCondition,
  likeToRegExp,
  type Condition,
  type ScalarValue,
} from "@tsmono/inspect-common/query";
import {
  combineFilters,
  type ColumnFilter,
} from "@tsmono/inspect-components/columnFilter";

/** What a cell is sorted and filtered by; null where the row has none. */
export type CellValue = string | number | null;

/**
 * How a column's values are read. A `time` is milliseconds since the epoch,
 * a `duration` seconds, a `number` a count, and `text` what the cell says.
 */
export type CellKind = "text" | "number" | "time" | "duration";

/** One column of a list: what it shows, and what it is sorted and filtered by. */
export interface ListColumn<Row> {
  /** The header, and the name the column is known by. */
  header: string;
  /** A hover tip on the header. */
  help?: string;
  kind: CellKind;
  /** The real value, not the text shown: a time, a number of seconds, a count. */
  value: (row: Row) => CellValue;
  /** What the column sorts by, where that isn't `value`'s own order. */
  order?: (row: Row) => CellValue;
  cell: (row: Row) => ReactNode;
  /** A hover tip on the cell, for text that may be cut short. */
  tip?: (row: Row) => string | undefined;
  /** The width in pixels it starts at. */
  width: number;
  /** Its share of the width the columns leave over; it keeps its own without. */
  grow?: number;
  /**
   * Every value the column can hold. Its filter then offers them to pick
   * from, and asks whether a row's is one of them or not, not what it contains.
   */
  choices?: readonly string[];
  /** Whether every row has a value, so the filter needn't ask for blank ones. */
  filled?: boolean;
}

/** A sort's comparison, ascending; a missing value is last in either direction. */
export const compareValues = (
  a: CellValue,
  b: CellValue,
  descending: boolean
): number => {
  if (a === null || b === null) {
    if (a === b) return 0;
    return (a === null) === descending ? -1 : 1;
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
};

const MINUTE_MS = 60_000;

// A value as a column's filter compares it: a time as the text the filter's
// own times are written in, so that the two compare as text. The filter
// takes a time to the minute, so a time is compared by its minute: "is" a
// minute holds for every time within it.
const filtered = (value: CellValue, kind: CellKind): ScalarValue =>
  kind === "time" && typeof value === "number"
    ? new Date(Math.floor(value / MINUTE_MS) * MINUTE_MS).toISOString()
    : value;

const compare = (cell: string | number, target: ScalarValue): number | null => {
  if (typeof cell === "number") {
    const number = typeof target === "number" ? target : Number(target);
    return Number.isNaN(number) || target === null ? null : cell - number;
  }
  if (target === null) return null;
  // Only a time is asked whether it is before or after, and its text is of
  // one width, so plain order is its order; text is asked only if it is equal.
  const text = String(target);
  return cell < text ? -1 : cell > text ? 1 : 0;
};

type Target = ScalarValue | ScalarValue[];

const like = (
  cell: string | number,
  pattern: Target,
  anyCase: boolean
): boolean =>
  typeof pattern === "string" &&
  likeToRegExp(pattern, anyCase).test(String(cell));

const among = (cell: string | number, list: Target): boolean =>
  Array.isArray(list) && list.some((item) => compare(cell, item) === 0);

const within = (cell: string | number, range: Target): boolean => {
  if (!Array.isArray(range) || range.length !== 2) return false;
  const [from = null, to = null] = range;
  const low = compare(cell, from);
  const high = compare(cell, to);
  return low !== null && high !== null && low >= 0 && high <= 0;
};

// Whether a row passes a condition the column filters compile to. A row
// with no value passes only "is blank": it is neither like nor unlike
// anything, as the other viewers' lists have it.
const passes = (
  condition: Condition,
  valueOf: (column: string) => ScalarValue
): boolean => {
  if (isCompoundCondition(condition)) {
    const left = passes(condition.left, valueOf);
    if (condition.operator === "NOT") return !left;
    if (condition.right === null) return left;
    return condition.operator === "AND"
      ? left && passes(condition.right, valueOf)
      : left || passes(condition.right, valueOf);
  }
  const cell = valueOf(condition.left);
  if (condition.operator === "IS NULL") return cell === null;
  if (condition.operator === "IS NOT NULL") return cell !== null;
  if (cell === null || typeof cell === "boolean") return false;
  const target = condition.right;
  const order = Array.isArray(target) ? null : compare(cell, target);
  switch (condition.operator) {
    case "=":
      return order === 0;
    case "!=":
      return order !== null && order !== 0;
    case "<":
      return order !== null && order < 0;
    case "<=":
      return order !== null && order <= 0;
    case ">":
      return order !== null && order > 0;
    case ">=":
      return order !== null && order >= 0;
    case "IN":
      return among(cell, target);
    case "NOT IN":
      return !among(cell, target);
    case "LIKE":
      return like(cell, target, false);
    case "NOT LIKE":
      return !like(cell, target, false);
    case "ILIKE":
      return like(cell, target, true);
    case "NOT ILIKE":
      return !like(cell, target, true);
    case "BETWEEN":
      return within(cell, target);
    case "NOT BETWEEN":
      return !within(cell, target);
    default:
      return false;
  }
};

/**
 * The rows a list shows of those the server holds: those that pass every
 * column's filter, in the order the sort gives. With no sort they stay in
 * the server's order, and rows a sort can't tell apart keep that order too,
 * so a row doesn't move as updates arrive.
 */
export const arrange = <Row>(
  rows: readonly Row[],
  columns: readonly ListColumn<Row>[],
  sorting: SortingState,
  filters: Record<string, ColumnFilter>
): Row[] => {
  const byName = new Map(columns.map((column) => [column.header, column]));
  const condition = combineFilters(filters);
  const kept =
    condition === undefined
      ? [...rows]
      : rows.filter((row) =>
          passes(condition, (name) => {
            const column = byName.get(name);
            return column ? filtered(column.value(row), column.kind) : null;
          })
        );
  const sorts = sorting.flatMap((sort) => {
    const column = byName.get(sort.id);
    return column ? [{ column, descending: sort.desc }] : [];
  });
  if (sorts.length === 0) return kept;
  return kept.sort((a, b) => {
    for (const { column, descending } of sorts) {
      const by = column.order ?? column.value;
      const order = compareValues(by(a), by(b), descending);
      if (order !== 0) return descending ? -order : order;
    }
    return 0;
  });
};
