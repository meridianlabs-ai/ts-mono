import { describe, expect, it } from "vitest";

import type {
  ColumnFilter,
  FilterSpec,
  FilterType,
} from "@tsmono/inspect-components/columnFilter";

import { arrange, compareValues, ListColumn } from "./rows";

interface Row {
  id: string;
  name: string | null;
  at: number | null;
  took: number | null;
  count: number | null;
}

const row = (id: string, fields: Partial<Row> = {}): Row => ({
  id,
  name: id,
  at: null,
  took: null,
  count: null,
  ...fields,
});

const COLUMNS: ListColumn<Row>[] = [
  {
    header: "Name",
    kind: "text",
    value: (r) => r.name,
    cell: () => null,
    width: 1,
  },
  {
    header: "At",
    kind: "time",
    value: (r) => r.at,
    cell: () => null,
    width: 1,
  },
  {
    header: "Took",
    kind: "duration",
    value: (r) => r.took,
    cell: () => null,
    width: 1,
  },
  {
    header: "Count",
    kind: "number",
    value: (r) => r.count,
    cell: () => null,
    width: 1,
  },
];

const filter = (
  columnId: string,
  filterType: FilterType,
  spec: FilterSpec
): Record<string, ColumnFilter> => ({
  [columnId]: { columnId, filterType, spec },
});

const ids = (rows: Row[]) => rows.map((r) => r.id).join(" ");

describe("the order of a list's rows", () => {
  const rows = [
    row("a", { took: 0.5, count: 10, at: Date.parse("2026-06-01T10:00:00Z") }),
    row("b", { took: null, count: 9, at: null }),
    row("c", { took: 12, count: 100, at: Date.parse("2026-05-30T08:00:00Z") }),
    row("d", { took: 0.002, count: 9, at: Date.parse("2026-06-01T09:00:00Z") }),
  ];

  it("is the server's while nothing sorts or filters them", () => {
    expect(ids(arrange(rows, COLUMNS, [], {}))).toBe("a b c d");
  });

  it.each([
    ["Took", false, "d a c b"],
    ["Took", true, "c a d b"],
    ["Count", false, "b d a c"],
    ["Count", true, "c a b d"],
    ["At", false, "c d a b"],
    ["At", true, "a d c b"],
  ])(
    "sorts by %s's real value (descending: %s), a missing one last, ties in the server's order",
    (id, desc, expected) => {
      expect(ids(arrange(rows, COLUMNS, [{ id, desc }], {}))).toBe(expected);
    }
  );

  it("sorts text with the numbers in it in order", () => {
    const named = [row("call-10"), row("call-9"), row("call-100")];
    expect(
      ids(arrange(named, COLUMNS, [{ id: "Name", desc: false }], {}))
    ).toBe("call-9 call-10 call-100");
  });

  it("sorts by a second column where the first can't tell rows apart", () => {
    expect(
      ids(
        arrange(
          rows,
          COLUMNS,
          [
            { id: "Count", desc: false },
            { id: "Took", desc: true },
          ],
          {}
        )
      )
    ).toBe("d b a c");
  });

  it("leaves the rows it was given as they were", () => {
    arrange(rows, COLUMNS, [{ id: "Took", desc: true }], {});
    expect(ids(rows)).toBe("a b c d");
  });
});

describe("a missing value", () => {
  it.each([false, true])("is last whichever way (descending: %s)", (desc) => {
    const sign = desc ? -1 : 1;
    expect(sign * compareValues(null, 3, desc)).toBeGreaterThan(0);
    expect(sign * compareValues(3, null, desc)).toBeLessThan(0);
    expect(compareValues(null, null, desc)).toBe(0);
  });
});

describe("a list's column filters", () => {
  const rows = [
    row("swe_fix", {
      took: 0.5,
      count: 10,
      at: Date.parse("2026-06-01T10:00:07.345Z"),
    }),
    row("web_research", {
      took: 2,
      count: 3,
      at: Date.parse("2026-06-02T10:00:00Z"),
    }),
    row("none", { name: null }),
    row("SWE_bench", {
      took: 30,
      count: 3,
      at: Date.parse("2026-06-03T10:00:00Z"),
    }),
  ];
  const kept = (filters: Record<string, ColumnFilter>) =>
    ids(arrange(rows, COLUMNS, [], filters));

  it.each<[string, FilterType, FilterSpec, string]>([
    [
      "Name",
      "string",
      { operator: "contains", value: "swe" },
      "swe_fix SWE_bench",
    ],
    [
      "Name",
      "string",
      { operator: "does not contain", value: "swe" },
      "web_research",
    ],
    [
      "Name",
      "string",
      { operator: "starts with", value: "web" },
      "web_research",
    ],
    ["Name", "string", { operator: "=", value: "swe_fix" }, "swe_fix"],
    [
      "Name",
      "string",
      { operator: "in", value: "swe_fix, web_research" },
      "swe_fix web_research",
    ],
    ["Name", "string", { operator: "is blank", value: "" }, "none"],
    [
      "Name",
      "string",
      { operator: "is not blank", value: "" },
      "swe_fix web_research SWE_bench",
    ],
    [
      "Count",
      "number",
      { operator: "=", value: "3" },
      "web_research SWE_bench",
    ],
    ["Count", "number", { operator: ">", value: "3" }, "swe_fix"],
    ["Took", "duration", { operator: "<", value: "1" }, "swe_fix"],
    [
      "Took",
      "duration",
      { operator: "between", value: "1", value2: "30" },
      "web_research SWE_bench",
    ],
    [
      "At",
      "datetime",
      { operator: ">=", value: "2026-06-02T00:00:00Z" },
      "web_research SWE_bench",
    ],
    // the filter takes a time to the minute, and a call ends within one
    [
      "At",
      "datetime",
      { operator: "=", value: "2026-06-01T10:00:00Z" },
      "swe_fix",
    ],
    [
      "At",
      "datetime",
      { operator: "!=", value: "2026-06-01T10:00:00Z" },
      "web_research SWE_bench",
    ],
    [
      "At",
      "datetime",
      { operator: ">", value: "2026-06-01T10:00:00Z" },
      "web_research SWE_bench",
    ],
    [
      "Count",
      "number",
      {
        operator: "=",
        value: "10",
        join: "or",
        second: { operator: "=", value: "3" },
      },
      "swe_fix web_research SWE_bench",
    ],
  ])("%s as %s, %j, keeps %s", (columnId, type, spec, expected) => {
    expect(kept(filter(columnId, type, spec))).toBe(expected);
  });

  it("keeps only the rows that pass every column's filter", () => {
    expect(
      kept({
        ...filter("Name", "string", { operator: "contains", value: "swe" }),
        ...filter("Count", "number", { operator: "=", value: "3" }),
      })
    ).toBe("SWE_bench");
  });

  it("filters before it sorts", () => {
    expect(
      ids(
        arrange(
          rows,
          COLUMNS,
          [{ id: "Took", desc: true }],
          filter("Name", "string", { operator: "is not blank", value: "" })
        )
      )
    ).toBe("SWE_bench web_research swe_fix");
  });
});
