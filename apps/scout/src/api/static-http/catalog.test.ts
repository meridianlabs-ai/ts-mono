// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { transcriptColumns as tc } from "../../query";
import { server } from "../../test/setup-msw";
import { setupZstdCompress } from "../../test/zstd";

import type { CatalogManifest } from "./bundle-format";
import { StaticCatalog } from "./catalog";

let compress: (data: unknown) => ArrayBuffer;

beforeAll(async () => {
  compress = await setupZstdCompress();
});

const baseUrl = "/bundle/api";

// Three shards globally sorted ascending by date (two rows each).
const shardRows = [
  [
    { transcript_id: "t1", date: "2026-01-01", model: "gpt-4", metadata: {} },
    {
      transcript_id: "t2",
      date: "2026-01-02",
      model: "claude-3",
      metadata: { difficulty: "hard" },
    },
  ],
  [
    {
      transcript_id: "t3",
      date: "2026-01-03",
      model: "gpt-4",
      metadata: { difficulty: "easy" },
    },
    {
      transcript_id: "t4",
      date: "2026-01-04",
      model: "claude-3",
      metadata: { difficulty: { level: 3 } },
    },
  ],
  [
    {
      transcript_id: "t5",
      date: "2026-01-05",
      model: "gpt-4",
      metadata: { difficulty: "hard" },
    },
    { transcript_id: "t6", date: "2026-01-06", model: "gpt-4", metadata: {} },
  ],
];

const manifest: CatalogManifest = {
  dir: "/transcripts",
  id_column: "transcript_id",
  row_count: 6,
  default_order: { column: "date", direction: "DESC" },
  shards: shardRows.map((rows, i) => ({
    path: `transcripts/catalog/shard-${i}.json.zst`,
    row_count: rows.length,
    min: rows[0]!.date,
    max: rows[rows.length - 1]!.date,
  })),
  column_values: "transcripts/columns.json",
};

let shardFetches: number[];

beforeEach(() => {
  shardFetches = [0, 0, 0];
  server.use(
    ...shardRows.map((rows, i) =>
      http.get(`${baseUrl}/transcripts/catalog/shard-${i}.json.zst`, () => {
        shardFetches[i]!++;
        return HttpResponse.arrayBuffer(compress(rows));
      })
    ),
    http.get(`${baseUrl}/transcripts/columns.json`, () =>
      HttpResponse.json({ model: ["claude-3", "gpt-4"] })
    )
  );
});

describe("StaticCatalog shard-skip fast path", () => {
  it("serves the first default-order page from the newest shard only", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const result = await catalog.query(
      undefined,
      { column: "date", direction: "DESC" },
      { limit: 2, direction: "forward" }
    );

    expect(result.items.map((r) => r["transcript_id"])).toEqual(["t6", "t5"]);
    expect(result.total_count).toBe(6);
    expect(result.next_cursor).toEqual({
      date: "2026-01-05",
      transcript_id: "t5",
    });
    expect(shardFetches).toEqual([0, 0, 1]);
  });

  it("serves cursor pages, skipping shards past the cursor", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const page2 = await catalog.query(
      undefined,
      { column: "date", direction: "DESC" },
      {
        limit: 2,
        direction: "forward",
        cursor: { date: "2026-01-05", transcript_id: "t5" },
      }
    );

    expect(page2.items.map((r) => r["transcript_id"])).toEqual(["t4", "t3"]);
    // shard-2's min ties with the cursor value, so it must be checked for
    // id-tiebreak rows; shard-0 is never touched.
    expect(shardFetches).toEqual([0, 1, 1]);
  });

  it("spans shards when a page straddles a boundary", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const result = await catalog.query(
      undefined,
      { column: "date", direction: "DESC" },
      { limit: 3, direction: "forward" }
    );

    expect(result.items.map((r) => r["transcript_id"])).toEqual([
      "t6",
      "t5",
      "t4",
    ]);
    expect(shardFetches).toEqual([0, 1, 1]);
  });

  it("serves ascending pages from the oldest shard", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const result = await catalog.query(
      undefined,
      { column: "date", direction: "ASC" },
      { limit: 2, direction: "forward" }
    );

    expect(result.items.map((r) => r["transcript_id"])).toEqual(["t1", "t2"]);
    expect(shardFetches).toEqual([1, 0, 0]);
  });

  it("keeps loading through boundary ties", async () => {
    const tiedRows = [
      [
        { transcript_id: "a", date: "2026-01-01" },
        { transcript_id: "d", date: "2026-01-02" },
      ],
      [
        { transcript_id: "b", date: "2026-01-02" },
        { transcript_id: "c", date: "2026-01-02" },
      ],
    ];
    const tiedManifest: CatalogManifest = {
      ...manifest,
      row_count: 4,
      shards: tiedRows.map((rows, i) => ({
        path: `tied/shard-${i}.json.zst`,
        row_count: rows.length,
        min: rows[0]!.date,
        max: rows[rows.length - 1]!.date,
      })),
    };
    server.use(
      ...tiedRows.map((rows, i) =>
        http.get(`${baseUrl}/tied/shard-${i}.json.zst`, () =>
          HttpResponse.arrayBuffer(compress(rows))
        )
      )
    );

    const catalog = new StaticCatalog(baseUrl, tiedManifest);
    const result = await catalog.query(
      undefined,
      { column: "date", direction: "ASC" },
      { limit: 2, direction: "forward" }
    );

    // The id tiebreak on 2026-01-02 pulls "b" from the second shard ahead
    // of "d" from the first; stopping at shard 0 would return ["a", "d"].
    expect(result.items.map((r) => r["transcript_id"])).toEqual(["a", "b"]);
  });
});

// One eval's transcripts share a date, so every shard can tie the page edge.
describe("StaticCatalog shards that all tie", () => {
  it("fetches the tied run in parallel and pages through it", async () => {
    const tiedShards = [0, 1, 2, 3].map((s) =>
      [0, 1].map((r) => ({
        transcript_id: `s${s}r${r}`,
        date: "2026-01-01",
      }))
    );
    let inFlight = 0;
    let maxInFlight = 0;
    server.use(
      ...tiedShards.map((rows, i) =>
        http.get(`${baseUrl}/alltied/shard-${i}.json.zst`, async () => {
          maxInFlight = Math.max(maxInFlight, ++inFlight);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inFlight--;
          return HttpResponse.arrayBuffer(compress(rows));
        })
      )
    );
    const catalog = new StaticCatalog(baseUrl, {
      ...manifest,
      row_count: 8,
      shards: tiedShards.map((rows, i) => ({
        path: `alltied/shard-${i}.json.zst`,
        row_count: rows.length,
        min: "2026-01-01",
        max: "2026-01-01",
      })),
    });
    const page = await catalog.query(
      undefined,
      { column: "date", direction: "DESC" },
      { limit: 2, direction: "forward" }
    );
    expect(page.items.map((r) => r["transcript_id"])).toEqual(["s0r0", "s0r1"]);
    expect(maxInFlight).toBeGreaterThan(1);
  });
});

// Inspect writes dates with local offsets. The bundler sorts them as text,
// as the server stores them, so paging must visit every row in text order.
describe("StaticCatalog dates with mixed UTC offsets", () => {
  const dates = [
    "2026-01-01T09:00:00+01:00",
    "2026-01-01T10:00:00-04:00",
    "2026-01-01T11:00:00+00:00",
    "2026-01-01T11:30:00+05:30",
    "2026-01-02T00:00:00-08:00",
  ];
  const rows = dates.map((date, i) => ({ transcript_id: `o${i}`, date }));
  const offsetShards = [rows.slice(0, 2), rows.slice(2, 4), rows.slice(4)];
  const offsetManifest: CatalogManifest = {
    ...manifest,
    row_count: rows.length,
    shards: offsetShards.map((shard, i) => ({
      path: `offsets/shard-${i}.json.zst`,
      row_count: shard.length,
      min: shard[0]?.date ?? null,
      max: shard.at(-1)?.date ?? null,
    })),
  };

  it.each(["ASC", "DESC"] as const)(
    "pages %s through every row in text order",
    async (direction) => {
      server.use(
        ...offsetShards.map((shard, i) =>
          http.get(`${baseUrl}/offsets/shard-${i}.json.zst`, () =>
            HttpResponse.arrayBuffer(compress(shard))
          )
        )
      );
      const catalog = new StaticCatalog(baseUrl, offsetManifest);
      const seen: unknown[] = [];
      let cursor: Record<string, unknown> | null | undefined;
      for (let i = 0; i < 5; i++) {
        const page = await catalog.query(
          undefined,
          { column: "date", direction },
          { limit: 2, direction: "forward", cursor }
        );
        seen.push(...page.items.map((r) => r["date"]));
        cursor = page.next_cursor;
        if (!cursor) break;
      }
      expect(seen).toEqual(direction === "ASC" ? dates : [...dates].reverse());
    }
  );
});

// Shard invariant 2: a shard holding a null date has a null `min`, which is
// how the shard skip pages through nulls.
describe("StaticCatalog null dates in the default order", () => {
  const nullShards = [
    [
      { transcript_id: "n1", date: null },
      { transcript_id: "n2", date: null },
    ],
    [
      { transcript_id: "n3", date: null },
      { transcript_id: "d1", date: "2026-01-01" },
    ],
    [
      { transcript_id: "d2", date: "2026-01-02" },
      { transcript_id: "d3", date: "2026-01-03" },
    ],
  ];
  const nullManifest: CatalogManifest = {
    ...manifest,
    row_count: 6,
    shards: nullShards.map((shard, i) => ({
      path: `nulls/shard-${i}.json.zst`,
      row_count: shard.length,
      min: shard[0]?.date ?? null,
      max: shard.at(-1)?.date ?? null,
    })),
  };
  const ascending = ["n1", "n2", "n3", "d1", "d2", "d3"];

  it.each([
    ["ASC", ascending],
    ["DESC", ["d3", "d2", "d1", "n1", "n2", "n3"]],
  ] as const)("pages %s through every row once", async (direction, ids) => {
    server.use(
      ...nullShards.map((shard, i) =>
        http.get(`${baseUrl}/nulls/shard-${i}.json.zst`, () =>
          HttpResponse.arrayBuffer(compress(shard))
        )
      )
    );
    const catalog = new StaticCatalog(baseUrl, nullManifest);
    const seen: unknown[] = [];
    let cursor: Record<string, unknown> | null | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await catalog.query(
        undefined,
        { column: "date", direction },
        { limit: 2, direction: "forward", cursor }
      );
      seen.push(...page.items.map((r) => r["transcript_id"]));
      cursor = page.next_cursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(ids);
  });
});

describe("StaticCatalog full-load path", () => {
  it("filters across all shards with correct total_count", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const result = await catalog.query(
      tc.model.eq("gpt-4"),
      { column: "date", direction: "DESC" },
      { limit: 2, direction: "forward" }
    );

    expect(result.items.map((r) => r["transcript_id"])).toEqual(["t6", "t5"]);
    expect(result.total_count).toBe(4);
    expect(result.next_cursor).toEqual({
      date: "2026-01-05",
      transcript_id: "t5",
    });
    expect(shardFetches).toEqual([1, 1, 1]);
  });

  it("caches shards across queries", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    await catalog.query(tc.model.eq("gpt-4"), undefined, undefined);
    await catalog.query(tc.model.eq("claude-3"), undefined, undefined);
    expect(shardFetches).toEqual([1, 1, 1]);
  });

  it("sorts by non-default columns via full load", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const result = await catalog.query(
      undefined,
      [
        { column: "model", direction: "ASC" },
        { column: "date", direction: "ASC" },
      ],
      { limit: 3, direction: "forward" }
    );
    expect(result.items.map((r) => r["transcript_id"])).toEqual([
      "t2",
      "t4",
      "t1",
    ]);
  });
});

// Pages backward from a cursor at t1 (date DESC), following each page's
// cursor until the listing runs out.
const backwardPages = async (
  catalog: StaticCatalog<Record<string, unknown>>,
  filter: Parameters<StaticCatalog<Record<string, unknown>>["query"]>[0]
): Promise<unknown[][]> => {
  const pages: unknown[][] = [];
  let cursor: Record<string, unknown> | null = {
    date: "2026-01-01",
    transcript_id: "t1",
  };
  while (cursor && pages.length < 5) {
    const result = await catalog.query(
      filter,
      { column: "date", direction: "DESC" },
      { limit: 2, direction: "backward", cursor }
    );
    pages.push(result.items.map((r) => r["transcript_id"]));
    cursor = result.next_cursor;
  }
  return pages;
};

describe("StaticCatalog backward pagination", () => {
  const expected = [["t3", "t2"], ["t5", "t4"], ["t6"]];

  it("follows backward cursors without repeating rows (shard-skip path)", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    expect(await backwardPages(catalog, undefined)).toEqual(expected);
  });

  it("follows backward cursors without repeating rows (full-load path)", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    expect(await backwardPages(catalog, tc.model.like("%"))).toEqual(expected);
  });
});

describe("StaticCatalog failure recovery", () => {
  it("retries shard fetches after a transient failure", async () => {
    let attempts = 0;
    const flakyManifest: CatalogManifest = {
      ...manifest,
      row_count: 2,
      shards: [
        {
          path: "flaky/shard-0.json.zst",
          row_count: 2,
          min: "2026-01-01",
          max: "2026-01-02",
        },
      ],
    };
    server.use(
      http.get(`${baseUrl}/flaky/shard-0.json.zst`, () => {
        attempts++;
        if (attempts === 1) {
          return HttpResponse.arrayBuffer(new ArrayBuffer(0), { status: 500 });
        }
        return HttpResponse.arrayBuffer(compress(shardRows[0]));
      })
    );

    const catalog = new StaticCatalog(baseUrl, flakyManifest);
    const query = () =>
      catalog.query(undefined, undefined, { limit: 10, direction: "forward" });

    await expect(query()).rejects.toThrow(/500/);
    // rejection must not be cached: the retry gets a fresh fetch
    const result = await query();
    expect(result.items.map((r) => r["transcript_id"])).toEqual(["t1", "t2"]);
    expect(attempts).toBe(2);
  });
});

describe("StaticCatalog distinct", () => {
  it("serves unfiltered distincts from the precomputed file", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const values = await catalog.distinct("model", undefined);
    expect(values).toEqual(["claude-3", "gpt-4"]);
    expect(shardFetches).toEqual([0, 0, 0]);
  });

  it("falls back to shard rows for a column named like an Object method", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    expect(await catalog.distinct("constructor", undefined)).toEqual([]);
  });

  it("computes filtered distincts from shard rows", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    const values = await catalog.distinct("model", tc.date.gte("2026-01-05"));
    expect(values).toEqual(["gpt-4"]);
  });

  it("resolves a metadata column the precomputed file lacks", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    // t4's object value is offered as its JSON text, as the server does.
    expect(await catalog.distinct("difficulty", undefined)).toEqual([
      "easy",
      "hard",
      '{"level": 3}',
    ]);
  });

  it("resolves a metadata column under a filter", async () => {
    const catalog = new StaticCatalog(baseUrl, manifest);
    expect(
      await catalog.distinct("difficulty", tc.date.gte("2026-01-05"))
    ).toEqual(["hard"]);
    expect(
      await catalog.distinct("metadata.difficulty", tc.model.eq("claude-3"))
    ).toEqual(["hard", '{"level": 3}']);
  });
});
