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
  cellText,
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
    // applyPagination sorts only the rows past the cursor.
    const { items, nextCursor } = applyPagination(
      pagination ? filtered : applyOrderBy(filtered, orderColumns),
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
      const precomputed = Object.hasOwn(values, column)
        ? values[column]
        : undefined;
      if (precomputed) return precomputed;
    }
    const rows = await this.loadAll();
    const filtered = filter
      ? rows.filter((row) => evaluateCondition(row, filter))
      : rows;
    return collectDistinct(filtered, column);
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

  // Once a page is full, a later shard can only add rows that tie the
  // window edge, so loading stops at the first shard that can't tie.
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

    let collected: T[] = [];
    for (const [i, shard] of ordered.entries()) {
      // Shards entirely on the already-seen side of the cursor can't
      // contribute; boundary ties (== cursor value) are kept for the id
      // tiebreak.
      if (cursor && cursorVal !== undefined) {
        if (!reverse && scalarCompare(shard.max, cursorVal) < 0) continue;
        if (reverse && scalarCompare(shard.min, cursorVal) > 0) continue;
      }

      // concat, not push(...rows): spreading a large shard overflows the stack.
      collected = collected.concat(await this.loadShard(shard));

      const qualifying = cursor
        ? collected.filter((row) =>
            cursorIncludes(row, cursor, sortColumns, pagination.direction)
          )
        : collected;
      if (qualifying.length < pagination.limit) continue;

      // Window edge value under the requested ordering: the limit-th
      // qualifying row (mirroring applyPagination's backward flip). Later
      // shards matter only if their leading edge ties with it, and those
      // form one run, since shards are sorted.
      const sorted = applyOrderBy(qualifying, sortColumns);
      if (pagination.direction === "backward") sorted.reverse();
      const windowEdge = sorted.slice(0, pagination.limit).at(-1);
      if (windowEdge) {
        const edgeValue = resolveCell(windowEdge, column);
        const tied: ShardEntry[] = [];
        for (const next of ordered.slice(i + 1)) {
          const leading = reverse ? next.max : next.min;
          if (scalarCompare(leading, edgeValue) !== 0) break;
          tied.push(next);
        }
        // In parallel: one eval's transcripts share a date, so the run can
        // be every shard in the catalog.
        const tiedRows = await Promise.all(tied.map((s) => this.loadShard(s)));
        collected = collected.concat(...tiedRows);
      }
      break;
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

// Resolved the way filters resolve a column, so metadata fields get
// suggestions too; objects are offered as the JSON text filters compare.
const collectDistinct = (
  rows: readonly Row[],
  column: string
): ScalarValue[] => {
  const seen = new Set<string>();
  const out: ScalarValue[] = [];
  for (const row of rows) {
    const value = cellText(resolveCell(row, column));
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
