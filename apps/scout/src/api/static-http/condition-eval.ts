import { likeToRegExp } from "@tsmono/inspect-common/query";
import { isRecord } from "@tsmono/util";

import type { Condition, OrderByModel } from "../../query";
import { isCompoundCondition, isTuple } from "../../query";
import type { Pagination } from "../../types/api-types";

/** A row's value for a filter or sort column. NaN reads as null, as SQLite
 *  stores it, so filters, sorting and cursors all treat it as missing. */
export const resolveCell = (
  row: Record<string, unknown>,
  column: string
): unknown => {
  const value = lookupCell(row, column);
  return Number.isNaN(value) ? null : value;
};

// Custom metadata fields are top-level filter columns on the server, so an
// unknown column falls back to dotted paths, then to `metadata`.
const lookupCell = (row: Record<string, unknown>, column: string): unknown => {
  // Own keys only: `in` would find Object.prototype's `constructor`.
  if (Object.hasOwn(row, column)) return row[column];

  if (column.includes(".")) {
    let value: unknown = row;
    for (const part of column.split(".")) {
      if (!isRecord(value) || !Object.hasOwn(value, part)) return undefined;
      value = value[part];
    }
    return value;
  }

  const metadata = row["metadata"];
  return isRecord(metadata) && Object.hasOwn(metadata, column)
    ? metadata[column]
    : undefined;
};

// Live Scout stores object and array cells as Python `json.dumps` text, so
// filters and suggestions use the same spelling.
export const jsonText = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(jsonText).join(", ")}]`;
  if (isRecord(value)) {
    const entries = Object.entries(value).map(
      ([k, v]) => `${asciiJson(k)}: ${jsonText(v)}`
    );
    return `{${entries.join(", ")}}`;
  }
  return asciiJson(value);
};

// json.dumps defaults to ensure_ascii: DEL and everything past it become
// \uXXXX, astral characters as their two surrogate halves.
const asciiJson = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`
  );

/** A cell as filters see it: objects and arrays become their JSON text. */
export const cellText = (raw: unknown): unknown =>
  isRecord(raw) || Array.isArray(raw) ? jsonText(raw) : raw;

/**
 * SQL three-valued truth: `null` is "unknown". Comparisons with a NULL
 * operand are unknown (so the row is excluded), and unknown propagates
 * through AND/OR/NOT per Kleene logic — matching how the server evaluates
 * the same Condition in SQL.
 */
type Truth = boolean | null;

/** Apply a Condition to a single row, returning whether it passes. */
export const evaluateCondition = (
  row: Record<string, unknown>,
  condition: Condition
): boolean => evaluateTruth(row, condition) === true;

const evaluateTruth = (
  row: Record<string, unknown>,
  condition: Condition
): Truth => {
  if (isCompoundCondition(condition)) {
    const left = evaluateTruth(row, condition.left);
    if (condition.operator === "NOT") {
      return left === null ? null : !left;
    }
    if (condition.right === null) return left;
    const right = evaluateTruth(row, condition.right);
    if (condition.operator === "AND") {
      if (left === false || right === false) return false;
      return left === null || right === null ? null : true;
    }
    // OR
    if (left === true || right === true) return true;
    return left === null || right === null ? null : false;
  }

  const raw = cellText(resolveCell(row, condition.left));
  // SQLite stores booleans as 0 and 1, and DuckDB compares them with
  // numbers the same way.
  const cell = typeof raw === "boolean" ? Number(raw) : raw;
  const target = condition.operator.includes("LIKE")
    ? condition.right
    : typedTarget(raw, condition.right);

  switch (condition.operator) {
    case "IS NULL":
      return cell === null || cell === undefined;
    case "IS NOT NULL":
      return cell !== null && cell !== undefined;
    case "IN":
      return inList(cell, target);
    case "NOT IN":
      return notInList(cell, target);
    default:
      break;
  }

  // Every remaining operator is a comparison: a NULL cell makes it unknown.
  if (cell === null || cell === undefined) return null;

  switch (condition.operator) {
    case "=":
      return target === null ? null : cell === target;
    case "!=":
      return target === null ? null : cell !== target;
    case "<":
      return target === null ? null : scalarCompare(cell, target) < 0;
    case "<=":
      return target === null ? null : scalarCompare(cell, target) <= 0;
    case ">":
      return target === null ? null : scalarCompare(cell, target) > 0;
    case ">=":
      return target === null ? null : scalarCompare(cell, target) >= 0;
    case "LIKE":
      return likeMatch(cell, target, false);
    case "NOT LIKE":
      return notTruth(likeMatch(cell, target, false));
    case "ILIKE":
      return likeMatch(cell, target, true);
    case "NOT ILIKE":
      return notTruth(likeMatch(cell, target, true));
    case "BETWEEN":
      return between(cell, target);
    case "NOT BETWEEN":
      return notTruth(between(cell, target));
    default:
      return false;
  }
};

// An operand takes the cell's type, as SQLite's column affinity converts it:
// the grid's string filters send "1" or "true" for a number or boolean cell,
// and a number or boolean against a text cell compares as its text.
const typedValue = (cell: unknown, v: unknown): unknown => {
  if (typeof cell === "string") {
    if (typeof v === "boolean") return v ? "1" : "0";
    return typeof v === "number" ? String(v) : v;
  }
  if (typeof cell !== "number" && typeof cell !== "boolean") return v;
  if (typeof v === "boolean") return Number(v);
  if (typeof v !== "string") return v;
  if (typeof cell === "boolean" && (v === "true" || v === "false")) {
    return v === "true" ? 1 : 0;
  }
  return kDecimal.test(v) ? Number(v) : v;
};

// What SQLite converts to a number: no hex, binary or octal prefixes.
const kDecimal = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;

const typedTarget = (cell: unknown, target: unknown): unknown =>
  Array.isArray(target)
    ? target.map((v) => typedValue(cell, v))
    : typedValue(cell, target);

const notTruth = (t: Truth): Truth => (t === null ? null : !t);

const isNullish = (v: unknown): boolean => v === null || v === undefined;

// Mirrors condition_sql.py: `IN (a, NULL)` adds `OR col IS NULL`, and
// `NOT IN (a, NULL)` adds `AND col IS NOT NULL`.
const inList = (cell: unknown, target: unknown): Truth => {
  if (!Array.isArray(target)) return false;
  const values = target.filter((v) => v !== null);
  const hasNull = values.length < target.length;
  if (isNullish(cell)) return hasNull ? true : values.length > 0 ? null : false;
  return values.includes(cell);
};

const notInList = (cell: unknown, target: unknown): Truth => {
  if (!Array.isArray(target) || target.length === 0) return true;
  const values = target.filter((v) => v !== null);
  const hasNull = values.length < target.length;
  if (isNullish(cell)) return hasNull ? false : null;
  return !values.includes(cell);
};

const between = (cell: unknown, target: unknown): Truth => {
  if (!isTuple(target)) return false;
  if (target[0] === null || target[1] === null) return null;
  return (
    scalarCompare(cell, target[0]) >= 0 && scalarCompare(cell, target[1]) <= 0
  );
};

const comparableString = (v: unknown): string => {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint")
    return v.toString();
  return jsonText(v);
};

// SQLite and DuckDB compare text by code point; JS `<` compares UTF-16 code
// units, which puts astral characters before U+E000–U+FFFF.
const codePointCompare = (a: string, b: string): number => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) return codePointRank(x) - codePointRank(y);
  }
  return a.length - b.length;
};

// Moves surrogates above U+E000–U+FFFF so code units rank as code points.
const codePointRank = (unit: number): number =>
  unit < 0xd800 ? unit : unit < 0xe000 ? unit + 0x2000 : unit - 0x800;

/** SQL-ish ordering: nulls sort first, numbers numerically, rest as strings. */
export const scalarCompare = (a: unknown, b: unknown): number => {
  if (a === b) return 0;
  if (isNullish(a)) return isNullish(b) ? 0 : -1;
  if (isNullish(b)) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  // Numbers before text, so a mixed column (scores) has one total order.
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  // Equal JSON text compares equal so the id tiebreaker decides, even for
  // two distinct objects with the same content.
  const sa = comparableString(a);
  const sb = comparableString(b);
  return codePointCompare(sa, sb);
};

// Compiled LIKE patterns are cached: the full-load path evaluates the same
// condition against ~100k rows, and compiling a RegExp per row is wasteful.
const likeRegexCache = new Map<string, RegExp>();

const likeRegex = (pattern: string, caseInsensitive: boolean): RegExp => {
  const key = (caseInsensitive ? "i:" : ":") + pattern;
  let re = likeRegexCache.get(key);
  if (!re) {
    re = likeToRegExp(pattern, caseInsensitive);
    if (likeRegexCache.size >= 500) likeRegexCache.clear();
    likeRegexCache.set(key, re);
  }
  return re;
};

// Numbers print as JS does (`1`, `1e-7`); SQLite prints a REAL as `1.0` or
// `1.0e-07`. See "Filter semantics" in docs/static-bundle-format.md.
const likeText = (cell: unknown): string =>
  typeof cell === "string" ? cell : JSON.stringify(cell);

const likeMatch = (
  cell: unknown,
  pattern: unknown,
  caseInsensitive: boolean
): Truth => {
  if (pattern === null) return null;
  if (typeof pattern !== "string") return false;
  return likeRegex(pattern, caseInsensitive).test(likeText(cell));
};

/** Stable, multi-column sort matching SQL semantics. */
export const applyOrderBy = <T extends Record<string, unknown>>(
  rows: readonly T[],
  orderBy: OrderByModel | OrderByModel[] | undefined
): T[] => {
  if (!orderBy) return [...rows];
  const orderColumns = Array.isArray(orderBy) ? orderBy : [orderBy];
  if (orderColumns.length === 0) return [...rows];
  return [...rows].sort((a, b) => {
    for (const ob of orderColumns) {
      const cmp = scalarCompare(
        resolveCell(a, ob.column),
        resolveCell(b, ob.column)
      );
      if (cmp !== 0) return ob.direction === "DESC" ? -cmp : cmp;
    }
    return 0;
  });
};

/** Apply cursor-based pagination matching the server's interpretation. */
export const applyPagination = <T extends Record<string, unknown>>(
  rows: readonly T[],
  orderBy: OrderByModel | OrderByModel[] | undefined,
  pagination: Pagination | undefined,
  idColumn: string
): { items: T[]; nextCursor: Record<string, unknown> | null } => {
  if (!pagination) return { items: [...rows], nextCursor: null };

  const orderColumns = orderBy
    ? Array.isArray(orderBy)
      ? orderBy
      : [orderBy]
    : [];
  // Server always appends a stable tiebreaker on the id column for cursoring.
  const sortColumns: OrderByModel[] = [
    ...orderColumns,
    { column: idColumn, direction: "ASC" },
  ];

  const cursor = pagination.cursor;
  const filtered = cursor
    ? rows.filter((row) =>
        cursorIncludes(row, cursor, sortColumns, pagination.direction)
      )
    : [...rows];

  const sorted = applyOrderBy(filtered, sortColumns);
  const backward = pagination.direction === "backward";
  if (backward) {
    sorted.reverse();
  }

  // A backward page is the rows nearest the cursor, in forward order. With
  // a cursor the server takes the farthest ones; the viewer never asks.
  const items = sorted.slice(0, pagination.limit);
  if (backward) {
    items.reverse();
  }

  // The next cursor is the page's far edge: last row forward, first back.
  const edge = backward ? items[0] : items.at(-1);
  const nextCursor =
    items.length === pagination.limit && edge
      ? Object.fromEntries(
          sortColumns.map((c) => [c.column, resolveCell(edge, c.column)])
        )
      : null;

  return { items, nextCursor };
};

/**
 * Decide whether a row is on the correct side of the cursor given the sort
 * columns and pagination direction. Used to skip already-seen rows.
 */
export const cursorIncludes = (
  row: Record<string, unknown>,
  cursor: { [key: string]: unknown },
  sortColumns: OrderByModel[],
  direction: "forward" | "backward"
): boolean => {
  for (const ob of sortColumns) {
    const cell = resolveCell(row, ob.column);
    const cursorVal = cursor[ob.column];
    const cmp = scalarCompare(cell, cursorVal);
    if (cmp === 0) continue;
    // Forward + ASC: include rows strictly greater than cursor.
    // Backward + ASC: include rows strictly less than cursor.
    const effective = ob.direction === "DESC" ? -cmp : cmp;
    return direction === "forward" ? effective > 0 : effective < 0;
  }
  return false;
};
