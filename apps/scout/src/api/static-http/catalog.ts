import type { Condition, OrderByModel, ScalarValue } from "../../query";
import type { Pagination } from "../../types/api-types";

import type {
  CatalogManifest,
  ColumnValuesFile,
  ShardEntry,
} from "./bundle-format";
import {
  applyOrderBy,
  applyPagination,
  cursorIncludes,
  evaluateCondition,
  resolveCell,
  scalarCompare,
} from "./condition-eval";
import { fetchJson, fetchJsonZst, joinUrl } from "./fetch";

type Row = Record<string, unknown>;

export interface ListingResult<T extends Row> {
  items: T[];
  total_count: number;
  next_cursor: Record<string, unknown> | null;
}

const normalizeOrderBy = (
  orderBy: OrderByModel | OrderByModel[] | undefined
): OrderByModel[] =>
  orderBy ? (Array.isArray(orderBy) ? orderBy : [orderBy]) : [];

/**
 * A sharded catalog listing backed by `.json.zst` shard files.
 *
 * Rows load lazily and cache in memory: arbitrary filters/sorts trigger a
 * one-time parallel load of all shards, while the default listing view
 * (no filter, sorted by the manifest's default_order column) fetches only
 * the shards whose min/max range overlaps the requested page.
 */
export class StaticCatalog<T extends Row> {
  private readonly shardRows = new Map<string, Promise<T[]>>();
  private allRowsPromise: Promise<T[]> | undefined;
  private columnValuesPromise: Promise<ColumnValuesFile> | undefined;

  constructor(
    private readonly baseUrl: string,
    private readonly manifest: CatalogManifest
  ) {}

  get idColumn(): string {
    return this.manifest.id_column;
  }

  async query(
    filter: Condition | undefined,
    orderBy: OrderByModel | OrderByModel[] | undefined,
    pagination: Pagination | undefined
  ): Promise<ListingResult<T>> {
    const orderColumns = normalizeOrderBy(orderBy);
    const shardOrder = this.shardSkipOrder(orderColumns);

    if (!filter && pagination && shardOrder) {
      return this.queryDefaultOrder(shardOrder, pagination);
    }

    const rows = await this.loadAll();
    const filtered = filter
      ? rows.filter((row) => evaluateCondition(row, filter))
      : rows;
    const ordered = applyOrderBy(filtered, orderColumns);
    const { items, nextCursor } = applyPagination(
      ordered,
      orderColumns,
      pagination,
      this.manifest.id_column
    );
    return {
      items,
      total_count: filtered.length,
      next_cursor: nextCursor,
    };
  }

  async distinct(
    column: string,
    filter: Condition | undefined
  ): Promise<ScalarValue[]> {
    if (!filter && this.manifest.column_values) {
      const values = await this.loadColumnValues(this.manifest.column_values);
      const precomputed = values[column];
      if (precomputed) return precomputed;
    }
    const rows = await this.loadAll();
    const filtered = filter
      ? rows.filter((row) => evaluateCondition(row, filter))
      : rows;
    return collectDistinct(filtered, column);
  }

  async hasRow(id: string): Promise<boolean> {
    const rows = await this.loadAll();
    return rows.some((row) => row[this.manifest.id_column] === id);
  }

  // Cached promises are evicted on rejection so a transient fetch failure
  // doesn't poison the cache — react-query retries then get a fresh attempt.

  private loadShard(entry: ShardEntry): Promise<T[]> {
    let promise = this.shardRows.get(entry.path);
    if (!promise) {
      promise = fetchJsonZst<T[]>(joinUrl(this.baseUrl, entry.path)).catch(
        (err: unknown) => {
          this.shardRows.delete(entry.path);
          throw err;
        }
      );
      this.shardRows.set(entry.path, promise);
    }
    return promise;
  }

  private loadAll(): Promise<T[]> {
    if (!this.allRowsPromise) {
      this.allRowsPromise = Promise.all(
        this.manifest.shards.map((s) => this.loadShard(s))
      )
        .then((chunks) => chunks.flat())
        .catch((err: unknown) => {
          this.allRowsPromise = undefined;
          throw err;
        });
    }
    return this.allRowsPromise;
  }

  private loadColumnValues(path: string): Promise<ColumnValuesFile> {
    if (!this.columnValuesPromise) {
      this.columnValuesPromise = fetchJson<ColumnValuesFile>(
        joinUrl(this.baseUrl, path)
      ).catch((err: unknown) => {
        this.columnValuesPromise = undefined;
        throw err;
      });
    }
    return this.columnValuesPromise;
  }

  /**
   * The shard-skip fast path applies only to pages of the default ordering:
   * a single orderBy on the manifest's default_order column, and no filter.
   * Returns that orderBy when it applies.
   */
  private shardSkipOrder(
    orderColumns: OrderByModel[]
  ): OrderByModel | undefined {
    const [only, ...rest] = orderColumns;
    return only &&
      rest.length === 0 &&
      only.column === this.manifest.default_order.column &&
      this.manifest.shards.length > 0
      ? only
      : undefined;
  }

  /**
   * Serve one page by loading shards in traversal order until the window is
   * full. Shards are written globally sorted ascending by the stat column,
   * so once `limit` qualifying rows are collected, later shards can only
   * contribute on boundary ties (equal stat value, id tiebreak) — detected
   * by comparing the next shard's leading edge against the window edge.
   */
  private async queryDefaultOrder(
    orderBy: OrderByModel,
    pagination: Pagination
  ): Promise<ListingResult<T>> {
    const column = orderBy.column;
    const idColumn = this.manifest.id_column;
    const sortColumns: OrderByModel[] = [
      orderBy,
      { column: idColumn, direction: "ASC" },
    ];

    // Traversal over the ASC-sorted shard list: requested DESC reads from the
    // end; backward pagination flips it again.
    const reverse =
      (orderBy.direction === "DESC") !== (pagination.direction === "backward");
    const ordered = reverse
      ? [...this.manifest.shards].reverse()
      : this.manifest.shards;

    const cursor = pagination.cursor ?? undefined;
    const cursorVal = cursor?.[column];

    const collected: T[] = [];
    for (const [i, shard] of ordered.entries()) {
      // Shards entirely on the already-seen side of the cursor can't
      // contribute; boundary ties (== cursor value) are kept for the id
      // tiebreak.
      if (cursor && cursorVal !== undefined) {
        if (!reverse && scalarCompare(shard.max, cursorVal) < 0) continue;
        if (reverse && scalarCompare(shard.min, cursorVal) > 0) continue;
      }

      collected.push(...(await this.loadShard(shard)));

      const qualifying = cursor
        ? collected.filter((row) =>
            cursorIncludes(row, cursor, sortColumns, pagination.direction)
          )
        : collected;
      if (qualifying.length < pagination.limit) continue;

      const next = ordered[i + 1];
      if (!next) break;

      // Window edge value under the requested ordering: the limit-th
      // qualifying row (mirroring applyPagination's backward flip). Later
      // shards matter only if their leading edge ties with it.
      const sorted = applyOrderBy(qualifying, sortColumns);
      if (pagination.direction === "backward") sorted.reverse();
      const windowEdge = sorted.slice(0, pagination.limit).at(-1);
      const nextLeading = reverse ? next.max : next.min;
      if (
        !windowEdge ||
        scalarCompare(nextLeading, resolveCell(windowEdge, column)) !== 0
      ) {
        break;
      }
    }

    const { items, nextCursor } = applyPagination(
      collected,
      orderBy,
      pagination,
      idColumn
    );
    return {
      items,
      total_count: this.manifest.row_count,
      next_cursor: nextCursor,
    };
  }
}

const isScalar = (value: unknown): value is ScalarValue =>
  value === null ||
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

/**
 * Distinct sorted scalar values for a column, resolved the way filters
 * resolve it (so custom metadata fields get suggestions too). Object values
 * can't be offered as a filter value and are skipped.
 */
const collectDistinct = (
  rows: readonly Row[],
  column: string
): ScalarValue[] => {
  const seen = new Set<string>();
  const out: ScalarValue[] = [];
  for (const row of rows) {
    const value = resolveCell(row, column);
    if (!isScalar(value)) continue;
    const key =
      value === null ? "__null__" : `${typeof value}:${String(value)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  out.sort(scalarCompare);
  return out;
};
