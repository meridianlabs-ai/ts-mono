// @vitest-environment jsdom
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { decompress } from "fzstd";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { isRecord, jsonParse } from "@tsmono/util";

import type {
  Condition,
  ConditionModel,
  LogicalOperatorModel,
  OrderByModel,
} from "../../query";
import { ConditionBuilder } from "../../query";
import { server } from "../../test/setup-msw";
import type { Pagination } from "../../types/api-types";
import type { ScalarValue, ScoutApiV2 } from "../api";

import { apiScoutStatic } from "./api-scout-static";
import type { BundleManifest } from "./bundle-format";
import { resolveCell, scalarCompare } from "./condition-eval";

type Row = Record<string, unknown>;

// Differential test against live `scout view`: each engine directory holds a
// bundle built by inspect_scout's bundler and the server's answers to a
// matrix of requests. See __fixtures__/conformance/README.md.

type Kind = "transcripts" | "scans";

interface ListingCase {
  id: string;
  kind: Kind;
  request: {
    filter?: ConditionModel | null;
    order_by?: OrderByModel | OrderByModel[] | null;
    pagination?: Pagination | null;
  };
}

interface DistinctCase {
  id: string;
  kind: Kind;
  distinct: { column: string; filter: ConditionModel | null };
}

type ConformanceCase = ListingCase | DistinctCase;

type Expected =
  { pages: unknown[][]; total_count: number } | { values: ScalarValue[] };

interface Disagreement {
  engine: string;
  reason: string;
  matches: (c: ConformanceCase) => boolean;
  // Only the order differs, so both sides must still hold the same rows.
  orderOnly?: boolean;
}

const filterOf = (c: ConformanceCase): ConditionModel | null | undefined =>
  "distinct" in c ? c.distinct.filter : c.request.filter;

// The case's filter when it is a single comparison.
const comparison = (
  c: ConformanceCase
): { column: string; operator: string; operand: unknown } | undefined => {
  const f = filterOf(c);
  return f && !f.is_compound && typeof f.left === "string" && f.operator
    ? { column: f.left, operator: f.operator, operand: f.right }
    : undefined;
};

const sortOf = (c: ConformanceCase): OrderByModel | undefined => {
  if ("distinct" in c) return undefined;
  const orderBy = c.request.order_by;
  return Array.isArray(orderBy) ? orderBy[0] : (orderBy ?? undefined);
};

const isLike = (operator: string | undefined): boolean =>
  operator?.includes("LIKE") ?? false;

// Known differences from live Scout, each with its cause. The engine ones
// are listed under "Filter semantics" in docs/static-bundle-format.md.
const kDisagreements: Disagreement[] = [
  {
    engine: "parquet",
    reason: "DuckDB sorts nulls last ascending",
    matches: (c) =>
      "distinct" in c ||
      (!c.request.pagination && sortOf(c)?.direction === "ASC"),
    orderOnly: true,
  },
  {
    engine: "parquet",
    reason: "live paging drops rows whose sort value is null",
    matches: (c) => !("distinct" in c) && !!c.request.pagination && !!sortOf(c),
  },
  {
    engine: "eval-logs",
    reason: "live paging drops rows whose sort value is null",
    matches: (c) =>
      c.kind === "scans" &&
      !("distinct" in c) &&
      !!c.request.pagination &&
      sortOf(c)?.column === "model" &&
      sortOf(c)?.direction === "DESC",
  },
  {
    engine: "eval-logs",
    reason: "the server's LIKE has no ESCAPE clause",
    matches: (c) => {
      const cmp = comparison(c);
      return (
        isLike(cmp?.operator) &&
        cmp?.column === "task_set" &&
        cmp.operand === "%\\_%"
      );
    },
  },
  {
    engine: "parquet",
    reason: "the server's LIKE has no ESCAPE clause",
    matches: (c) => {
      const cmp = comparison(c);
      if (!isLike(cmp?.operator) || typeof cmp?.operand !== "string") {
        return false;
      }
      return cmp.column === "model"
        ? cmp.operand === "%\\_%"
        : ["score", "agent_args"].includes(cmp.column) &&
            cmp.operand.includes("\\");
    },
  },
  {
    engine: "eval-logs",
    reason: "SQLite's LIKE ignores ASCII case",
    matches: (c) => {
      const cmp = comparison(c);
      return (
        (cmp?.operator === "LIKE" || cmp?.operator === "NOT LIKE") &&
        cmp.column === "model" &&
        (cmp.operand === "%CLAUDE%" ||
          (c.kind === "scans" && cmp.operand === "%claude%"))
      );
    },
  },
  {
    engine: "eval-logs",
    reason: "SQLite's ILIKE folds only ASCII case",
    matches: (c) => {
      const cmp = comparison(c);
      return (
        c.kind === "scans" &&
        (cmp?.operator === "ILIKE" || cmp?.operator === "NOT ILIKE") &&
        ["model", "tags"].includes(cmp.column) &&
        cmp.operand === "%\u00e9%"
      );
    },
  },
  {
    engine: "eval-logs",
    reason: 'SQLite compares a boolean column with the text "true" as text',
    matches: (c) => {
      const cmp = comparison(c);
      return (
        cmp?.column === "success" &&
        cmp.operand === "true" &&
        ["=", "!=", "<", ">="].includes(cmp.operator)
      );
    },
  },
  {
    engine: "eval-logs",
    reason: "SQLite stores booleans as 0 and 1",
    matches: (c) => "distinct" in c && c.distinct.column === "success",
  },
  {
    engine: "parquet",
    reason: "DuckDB reads hex text as a number",
    matches: (c) => {
      const cmp = comparison(c);
      return (
        cmp?.operand === "0x10" &&
        cmp.column === "total_tokens" &&
        ["<", "<=", ">", ">="].includes(cmp.operator)
      );
    },
  },
];

const fixtureRoot = join(
  process.cwd(),
  "src/api/static-http/__fixtures__/conformance"
);

const engines = readdirSync(fixtureRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const readJson = <T>(...parts: string[]): T =>
  jsonParse<T>(readFileSync(join(fixtureRoot, ...parts), "utf-8"));

const readJsonZst = <T>(...parts: string[]): T =>
  jsonParse<T>(
    new TextDecoder().decode(
      decompress(readFileSync(join(fixtureRoot, ...parts)))
    )
  );

const bundleUrl = (engine: string): string => `/conformance/${engine}/api`;

beforeEach(() => {
  server.use(
    http.get("/conformance/:engine/api/*", ({ params }) => {
      const engine = String(params["engine"]);
      const rest = params["0"];
      const path = Array.isArray(rest) ? rest.join("/") : String(rest);
      const bytes = readFileSync(join(fixtureRoot, engine, "api", path));
      return HttpResponse.arrayBuffer(new Uint8Array(bytes).buffer);
    })
  );
});

const rowSet = (result: Expected | undefined): string[] =>
  (result ? ("pages" in result ? result.pages.flat() : result.values) : [])
    .map((v) => JSON.stringify(v))
    .sort();

const isLogical = (op: unknown): op is LogicalOperatorModel =>
  op === "AND" || op === "OR" || op === "NOT";

const isConditionModel = (v: unknown): v is ConditionModel =>
  isRecord(v) && typeof v["is_compound"] === "boolean";

// The fixture holds the wire JSON; the static API takes builder Conditions.
const toCondition = (m: ConditionModel): Condition => {
  const { left, operator, right } = m;
  if (m.is_compound) {
    if (!isConditionModel(left) || !isLogical(operator)) {
      throw new Error(`Bad compound condition: ${JSON.stringify(m)}`);
    }
    return ConditionBuilder.compound(
      operator,
      toCondition(left),
      isConditionModel(right) ? toCondition(right) : null
    );
  }
  if (
    typeof left !== "string" ||
    !operator ||
    isLogical(operator) ||
    isConditionModel(right)
  ) {
    throw new Error(`Bad simple condition: ${JSON.stringify(m)}`);
  }
  return ConditionBuilder.simple(left, operator, right ?? null);
};

const toFilter = (m: ConditionModel | null | undefined) =>
  m ? toCondition(m) : undefined;

const listingPages = async (
  api: ScoutApiV2,
  idColumn: string,
  c: ListingCase
): Promise<{ pages: unknown[][]; total_count: number }> => {
  const { filter, order_by, pagination } = c.request;
  const pages: unknown[][] = [];
  let cursor = pagination?.cursor ?? null;
  let totalCount = 0;
  // Bounded so a cursor that never ends fails instead of hanging.
  for (let i = 0; i < 1000; i++) {
    const args = [
      "",
      toFilter(filter),
      order_by ?? undefined,
      pagination ? { ...pagination, cursor } : undefined,
    ] as const;
    const page =
      c.kind === "transcripts"
        ? await api.getTranscripts(...args)
        : await api.getScans(...args);
    if (i === 0) totalCount = page.total_count;
    pages.push(
      page.items.map((item: Record<string, unknown>) => item[idColumn])
    );
    cursor = page.next_cursor ?? null;
    if (!cursor) break;
  }
  return { pages, total_count: totalCount };
};

const distinctValues = (
  api: ScoutApiV2,
  c: DistinctCase
): Promise<ScalarValue[]> =>
  c.kind === "transcripts"
    ? api.getTranscriptsColumnValues(
        "",
        c.distinct.column,
        toFilter(c.distinct.filter)
      )
    : api.getScansColumnValues(
        "",
        c.distinct.column,
        toFilter(c.distinct.filter)
      );

describe.each(engines)("static API matches live scout view (%s)", (engine) => {
  const cases = readJsonZst<ConformanceCase[]>(engine, "cases.json.zst");
  const expected = readJsonZst<Record<string, Expected>>(
    engine,
    "expected.json.zst"
  );
  const manifest = readJson<BundleManifest>(engine, "api", "manifest.json");

  // One API per engine: its catalogs are read-only once loaded, and
  // decompressing the shards per case would dominate the run.
  const api = apiScoutStatic({ bundleBaseUrl: bundleUrl(engine) });

  const run = async (c: ConformanceCase): Promise<Expected> =>
    "distinct" in c
      ? { values: await distinctValues(api, c) }
      : listingPages(api, manifest[c.kind]?.id_column ?? "", c);

  const rowsById = new Map<Kind, Promise<Map<unknown, Row>>>();
  const loadRows = (kind: Kind): Promise<Map<unknown, Row>> => {
    let rows = rowsById.get(kind);
    if (!rows) {
      const idColumn = manifest[kind]?.id_column ?? "";
      rows = (
        kind === "transcripts" ? api.getTranscripts("") : api.getScans("")
      ).then(
        (r) => new Map(r.items.map((row: Row) => [row[idColumn], row] as const))
      );
      rowsById.set(kind, rows);
    }
    return rows;
  };

  // Without a page there is no id tiebreak, so SQL leaves the order of rows
  // that tie on every ORDER BY column (all rows, with no ORDER BY) to the
  // engine. Such runs compare as sets.
  const comparable = async (
    c: ConformanceCase,
    result: Expected | undefined
  ): Promise<unknown> => {
    if (!result || !("pages" in result) || "distinct" in c) return result;
    if (c.request.pagination) return result;
    const rows = await loadRows(c.kind);
    const orderBy = c.request.order_by ?? [];
    const columns = Array.isArray(orderBy) ? orderBy : [orderBy];
    const ties = (a: unknown, b: unknown): boolean =>
      columns.every(
        ({ column }) =>
          scalarCompare(
            resolveCell(rows.get(a) ?? {}, column),
            resolveCell(rows.get(b) ?? {}, column)
          ) === 0
      );
    const pages = result.pages.map((page) => {
      const runs: unknown[][] = [];
      for (const id of page) {
        const last = runs.at(-1);
        if (last && ties(last[0], id)) last.push(id);
        else runs.push([id]);
      }
      return runs.map((run) => run.map(String).sort());
    });
    return { ...result, pages };
  };

  const disagreement = (c: ConformanceCase): Disagreement | undefined =>
    kDisagreements.find((d) => d.engine === engine && d.matches(c));
  const matching = cases.filter((c) => disagreement(c) === undefined);
  const differing = cases.flatMap((c) => {
    const d = disagreement(c);
    return d
      ? [{ ...c, reason: d.reason, orderOnly: d.orderOnly ?? false }]
      : [];
  });

  it.each(matching)("$id", async (c) => {
    expect(await comparable(c, await run(c)), JSON.stringify(c)).toEqual(
      await comparable(c, expected[c.id])
    );
  });

  // Known disagreements still run, so one that stops differing shows up and
  // its rule can go.
  it.each(differing)("$id differs: $reason", async (c) => {
    const got = await run(c);
    const want = expected[c.id];
    expect(await comparable(c, got), JSON.stringify(c)).not.toEqual(
      await comparable(c, want)
    );
    expect(c.orderOnly ? rowSet(got) : null).toEqual(
      c.orderOnly ? rowSet(want) : null
    );
  });
});
