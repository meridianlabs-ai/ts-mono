import { describe, expect, it } from "vitest";

import { ConditionBuilder, transcriptColumns as tc } from "../../query";
import type { Pagination } from "../../types/api-types";

import {
  applyOrderBy,
  applyPagination,
  evaluateCondition,
  jsonText,
  resolveCell,
} from "./condition-eval";

const row = (overrides: Record<string, unknown>): Record<string, unknown> => ({
  transcript_id: "t1",
  model: "gpt-4",
  score: 0.5,
  error: null,
  metadata: {},
  ...overrides,
});

describe("evaluateCondition", () => {
  it("handles comparison operators", () => {
    expect(evaluateCondition(row({}), tc.model.eq("gpt-4"))).toBe(true);
    expect(evaluateCondition(row({}), tc.model.ne("gpt-4"))).toBe(false);
    expect(evaluateCondition(row({}), tc.score.gt(0.4))).toBe(true);
    expect(evaluateCondition(row({}), tc.score.gt(0.5))).toBe(false);
    expect(evaluateCondition(row({}), tc.score.gte(0.5))).toBe(true);
    expect(evaluateCondition(row({}), tc.score.lt(0.5))).toBe(false);
    expect(evaluateCondition(row({}), tc.score.lte(0.5))).toBe(true);
  });

  // The grid's score filter is a string filter, so it sends "1" for a
  // numeric score. DuckDB and SQLite both compare that as the number 1.
  it("compares a numeric string with a numeric cell as a number", () => {
    const one = row({ score: 1 });
    expect(evaluateCondition(one, tc.score.eq("1"))).toBe(true);
    expect(evaluateCondition(one, tc.score.eq("1.0"))).toBe(true);
    expect(evaluateCondition(one, tc.score.ne("1"))).toBe(false);
    expect(evaluateCondition(one, tc.score.in(["0.5", "1"]))).toBe(true);
    expect(evaluateCondition(one, tc.score.notIn(["1"]))).toBe(false);
    expect(evaluateCondition(one, tc.score.lt("10"))).toBe(true);
    expect(evaluateCondition(one, tc.score.between("0.5", "2"))).toBe(true);
    // A boolean score matches the "true"/"false" a string filter sends.
    expect(evaluateCondition(row({ score: true }), tc.score.eq("true"))).toBe(
      true
    );
    expect(
      evaluateCondition(row({ score: false }), tc.score.in(["true"]))
    ).toBe(false);
    // LIKE patterns stay text.
    expect(evaluateCondition(row({ score: 5 }), tc.score.like("5"))).toBe(true);
    expect(evaluateCondition(row({ score: 5 }), tc.score.notLike("5"))).toBe(
      false
    );
    // Only decimal text converts, as in SQLite: Number() would also read
    // hex, binary and octal prefixes.
    expect(evaluateCondition(row({ score: 16 }), tc.score.eq("0x10"))).toBe(
      false
    );
    expect(evaluateCondition(one, tc.score.eq("0b1"))).toBe(false);
    expect(evaluateCondition(row({ score: 7 }), tc.score.eq("0o7"))).toBe(
      false
    );
    expect(evaluateCondition(row({ score: 100 }), tc.score.eq("1e2"))).toBe(
      true
    );
    expect(evaluateCondition(one, tc.score.eq(" +1. "))).toBe(true);
    // A text score stays a string comparison.
    expect(evaluateCondition(row({ score: "C" }), tc.score.eq("C"))).toBe(true);
    expect(evaluateCondition(one, tc.score.eq("C"))).toBe(false);
  });

  // SQLite's column affinity, which DuckDB shares for booleans: a boolean
  // is 0 or 1, and a number or boolean against text compares as text.
  it("converts operands the way SQLite's column affinity does", () => {
    const yes = row({ score: true });
    expect(evaluateCondition(yes, tc.score.eq(1))).toBe(true);
    expect(evaluateCondition(yes, tc.score.gt(0))).toBe(true);
    expect(evaluateCondition(yes, tc.score.lt("1"))).toBe(false);
    expect(evaluateCondition(yes, tc.score.like("1"))).toBe(true);
    expect(evaluateCondition(row({ score: 0 }), tc.score.eq(false))).toBe(true);
    const text = row({ model: "1" });
    expect(evaluateCondition(text, tc.model.eq(1))).toBe(true);
    expect(evaluateCondition(text, tc.model.eq(true))).toBe(true);
    // "10" < "9" as text, though 10 > 9 as numbers.
    expect(evaluateCondition(row({ model: "10" }), tc.model.lt(9))).toBe(true);
  });

  it("handles IN / NOT IN", () => {
    expect(evaluateCondition(row({}), tc.model.in(["gpt-4", "claude-3"]))).toBe(
      true
    );
    expect(evaluateCondition(row({}), tc.model.in(["claude-3"]))).toBe(false);
    expect(evaluateCondition(row({}), tc.model.notIn(["claude-3"]))).toBe(true);
  });

  it("handles LIKE / ILIKE wildcards", () => {
    expect(evaluateCondition(row({}), tc.model.like("gpt%"))).toBe(true);
    expect(evaluateCondition(row({}), tc.model.like("GPT%"))).toBe(false);
    expect(evaluateCondition(row({}), tc.model.ilike("GPT%"))).toBe(true);
    expect(evaluateCondition(row({}), tc.model.like("gpt-_"))).toBe(true);
    expect(evaluateCondition(row({}), tc.model.like("gpt-__"))).toBe(false);
    // regex metacharacters in the pattern are literals
    expect(evaluateCondition(row({ model: "a.b" }), tc.model.like("a.b"))).toBe(
      true
    );
    expect(evaluateCondition(row({ model: "axb" }), tc.model.like("a.b"))).toBe(
      false
    );
    // * and ? are SQL-literal too, not regex quantifiers
    expect(evaluateCondition(row({ model: "a*b" }), tc.model.like("a*b"))).toBe(
      true
    );
    expect(evaluateCondition(row({ model: "aab" }), tc.model.like("a*b"))).toBe(
      false
    );
    expect(evaluateCondition(row({ model: "b" }), tc.model.like("a*b"))).toBe(
      false
    );
    expect(evaluateCondition(row({ model: "a?" }), tc.model.like("a?"))).toBe(
      true
    );
    expect(evaluateCondition(row({ model: "a" }), tc.model.like("a?"))).toBe(
      false
    );
  });

  it("treats NaN as missing in filters, as it sorts", () => {
    const r = row({ score: Number.NaN });
    expect(evaluateCondition(r, tc.score.isNull())).toBe(true);
    expect(evaluateCondition(r, tc.score.isNotNull())).toBe(false);
    expect(evaluateCondition(r, tc.score.lt(1))).toBe(false);
    expect(evaluateCondition(r, tc.score.ne(1))).toBe(false);
    expect(evaluateCondition(r, tc.score.in([null]))).toBe(true);
  });

  it("handles NULL checks", () => {
    expect(evaluateCondition(row({}), tc.error.isNull())).toBe(true);
    expect(evaluateCondition(row({}), tc.error.isNotNull())).toBe(false);
    // missing columns are null-like
    expect(evaluateCondition(row({}), tc.field("absent").isNull())).toBe(true);
  });

  it("handles BETWEEN", () => {
    expect(evaluateCondition(row({}), tc.score.between(0.1, 0.9))).toBe(true);
    expect(evaluateCondition(row({}), tc.score.between(0.6, 0.9))).toBe(false);
    expect(evaluateCondition(row({}), tc.score.notBetween(0.6, 0.9))).toBe(
      true
    );
  });

  it("handles AND / OR / NOT compounds", () => {
    const and = tc.model.eq("gpt-4").and(tc.score.gt(0.4));
    const or = tc.model.eq("nope").or(tc.score.gt(0.4));
    const not = tc.model.eq("gpt-4").not();
    expect(evaluateCondition(row({}), and)).toBe(true);
    expect(evaluateCondition(row({}), or)).toBe(true);
    expect(evaluateCondition(row({}), not)).toBe(false);
  });

  it("excludes NULL cells from comparisons and negations (SQL semantics)", () => {
    const r = row({ score: null });
    // a NULL operand makes the predicate unknown → row excluded
    expect(evaluateCondition(r, tc.score.eq(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.ne(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.lt(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.lte(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.gt(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.gte(0.5))).toBe(false);
    expect(evaluateCondition(r, tc.score.in([0.5]))).toBe(false);
    expect(evaluateCondition(r, tc.score.notIn([0.5]))).toBe(false);
    expect(evaluateCondition(r, tc.score.between(0, 1))).toBe(false);
    expect(evaluateCondition(r, tc.score.notBetween(0, 1))).toBe(false);
    expect(evaluateCondition(row({ model: null }), tc.model.like("g%"))).toBe(
      false
    );
    expect(
      evaluateCondition(row({ model: null }), tc.model.notLike("g%"))
    ).toBe(false);
  });

  it("propagates unknown through NOT/AND/OR (Kleene logic)", () => {
    const r = row({ score: null });
    // NOT(unknown) is unknown → excluded, matching SQL
    expect(evaluateCondition(r, tc.score.lt(0.5).not())).toBe(false);
    // unknown AND true → unknown; unknown OR true → true
    expect(
      evaluateCondition(r, tc.score.lt(0.5).and(tc.model.eq("gpt-4")))
    ).toBe(false);
    expect(
      evaluateCondition(r, tc.score.lt(0.5).or(tc.model.eq("gpt-4")))
    ).toBe(true);
    // false stays dominant over unknown for AND's negation
    expect(
      evaluateCondition(r, tc.score.lt(0.5).and(tc.model.eq("nope")).not())
    ).toBe(true);
  });

  // Scout's server rewrites IN (a, NULL) as `IN (a) OR IS NULL` and
  // NOT IN (a, NULL) as `NOT IN (a) AND IS NOT NULL`.
  it("treats NULLs inside IN lists as Scout's server does", () => {
    const nullModel = row({ model: null });
    expect(evaluateCondition(row({}), tc.model.in(["gpt-4", null]))).toBe(true);
    expect(evaluateCondition(row({}), tc.model.in(["nope", null]))).toBe(false);
    expect(evaluateCondition(row({}), tc.model.notIn(["nope", null]))).toBe(
      true
    );
    expect(evaluateCondition(row({}), tc.model.notIn(["gpt-4", null]))).toBe(
      false
    );
    expect(evaluateCondition(nullModel, tc.model.in(["nope", null]))).toBe(
      true
    );
    expect(evaluateCondition(nullModel, tc.model.in([null]))).toBe(true);
    expect(evaluateCondition(nullModel, tc.model.notIn(["nope", null]))).toBe(
      false
    );
    expect(
      evaluateCondition(nullModel, tc.model.in(["nope", null]).not())
    ).toBe(false);
  });

  it("treats empty IN lists as constants", () => {
    expect(evaluateCondition(row({}), tc.model.in([]))).toBe(false);
    expect(evaluateCondition(row({}), tc.model.notIn([]))).toBe(true);
    expect(evaluateCondition(row({ model: null }), tc.model.notIn([]))).toBe(
      true
    );
  });

  it("reads backslash escapes in LIKE patterns as the filter UI writes them", () => {
    const pct = ConditionBuilder.simple("model", "ILIKE", "%50\\%%");
    expect(evaluateCondition(row({ model: "a 50% cut" }), pct)).toBe(true);
    expect(evaluateCondition(row({ model: "a 500 cut" }), pct)).toBe(false);
    const under = ConditionBuilder.simple("model", "LIKE", "a\\_b");
    expect(evaluateCondition(row({ model: "a_b" }), under)).toBe(true);
    expect(evaluateCondition(row({ model: "axb" }), under)).toBe(false);
  });

  it("matches LIKE wildcards across newlines", () => {
    const r = row({ error: "Traceback:\nValueError: boom" });
    expect(evaluateCondition(r, tc.error.like("%boom%"))).toBe(true);
    expect(evaluateCondition(r, tc.error.notLike("%boom%"))).toBe(false);
    expect(evaluateCondition(r, tc.error.like("Traceback:_Value%"))).toBe(true);
  });

  it("spells JSON text exactly as Python's json.dumps does", () => {
    // Expected value is Python's own output for the same object.
    expect(
      jsonText({
        label: "\u00e9\u007f",
        emoji: "\u{1F600}",
        q: 'a"b/c',
        n: 1.5,
        b: true,
        z: null,
        list: [1, "x"],
      })
    ).toBe(
      '{"label": "\\u00e9\\u007f", "emoji": "\\ud83d\\ude00", "q": "a\\"b/c", "n": 1.5, "b": true, "z": null, "list": [1, "x"]}'
    );
  });

  it("matches non-ASCII text inside an object-valued cell as its escape", () => {
    const r = row({ metadata: { label: "caf\u00e9" } });
    const metadata = tc.field("metadata");
    expect(evaluateCondition(r, metadata.like("%caf\u00e9%"))).toBe(false);
    // The filter UI writes a typed backslash as `\\`.
    expect(evaluateCondition(r, metadata.like("%caf\\\\u00e9%"))).toBe(true);
  });

  it("compares an object-valued cell by its JSON text", () => {
    const r = row({ metadata: { team: "alpha", tags: ["a", "b"] } });
    // json.dumps text, as both live engines store these columns.
    const text = '{"team": "alpha", "tags": ["a", "b"]}';
    expect(evaluateCondition(r, tc.field("metadata").eq(text))).toBe(true);
    expect(evaluateCondition(r, tc.field("metadata").ne(text))).toBe(false);
    expect(evaluateCondition(r, tc.field("metadata").in([text]))).toBe(true);
    expect(evaluateCondition(r, tc.field("metadata").notIn([text]))).toBe(
      false
    );
  });

  it("matches LIKE against an object-valued cell's JSON text", () => {
    const r = row({ metadata: { tags: ["alpha", "beta"] } });
    expect(
      evaluateCondition(r, tc.field("tags").like('%"alpha", "beta"%'))
    ).toBe(true);
    expect(evaluateCondition(r, tc.field("tags").notLike("%beta%"))).toBe(
      false
    );
    expect(evaluateCondition(row({ score: 0.5 }), tc.score.like("0.%"))).toBe(
      true
    );
  });

  it("resolves a metadata field named like an Object method", () => {
    const r = row({ metadata: { constructor: "x" } });
    expect(evaluateCondition(r, tc.field("constructor").eq("x"))).toBe(true);
    expect(evaluateCondition(row({}), tc.field("valueOf").isNull())).toBe(true);
  });

  it("resolves custom columns through the metadata object", () => {
    const r = row({ metadata: { difficulty: "hard" } });
    expect(evaluateCondition(r, tc.field("difficulty").eq("hard"))).toBe(true);
    expect(
      evaluateCondition(r, tc.field("metadata.difficulty").eq("hard"))
    ).toBe(true);
  });
});

describe("resolveCell", () => {
  it("prefers direct columns over metadata fallback", () => {
    expect(resolveCell({ model: "a", metadata: { model: "b" } }, "model")).toBe(
      "a"
    );
  });

  it("traverses dotted paths", () => {
    expect(resolveCell({ a: { b: { c: 1 } } }, "a.b.c")).toBe(1);
    expect(resolveCell({ a: 2 }, "a.b.c")).toBeUndefined();
  });
});

describe("applyOrderBy", () => {
  // UTF-16 code units would put the astral emoji (a surrogate pair) first.
  it("orders text by code point, as SQLite and DuckDB do", () => {
    const rows = [{ m: "\u{1F600}x" }, { m: "\uFF5E" }, { m: "z" }];
    expect(
      applyOrderBy(rows, { column: "m", direction: "ASC" }).map((r) => r.m)
    ).toEqual(["z", "\uFF5E", "\u{1F600}x"]);
  });

  // SQLite's order, which serves scans and eval-log transcripts. DuckDB
  // transcript databases put ASC nulls last instead (see "Filter semantics"
  // in docs/static-bundle-format.md).
  it("sorts multi-column with nulls first ascending and last descending", () => {
    const rows = [
      { a: 2, b: "x" },
      { a: 1, b: "y" },
      { a: null, b: "z" },
      { a: 1, b: "x" },
    ];
    const sorted = applyOrderBy(rows, [
      { column: "a", direction: "ASC" },
      { column: "b", direction: "DESC" },
    ]);
    expect(sorted).toEqual([
      { a: null, b: "z" },
      { a: 1, b: "y" },
      { a: 1, b: "x" },
      { a: 2, b: "x" },
    ]);
    expect(
      applyOrderBy(rows, { column: "a", direction: "DESC" }).map((r) => r.a)
    ).toEqual([2, 1, 1, null]);
  });
});

describe("applyPagination", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    transcript_id: `t${i}`,
    date: `2026-01-0${i + 1}`,
  }));
  const orderBy = { column: "date", direction: "DESC" as const };

  it("windows forward and emits a cursor only when the page is full", () => {
    const page1 = applyPagination(
      rows,
      orderBy,
      { limit: 2, direction: "forward" },
      "transcript_id"
    );
    expect(page1.items.map((r) => r.date)).toEqual([
      "2026-01-05",
      "2026-01-04",
    ]);
    expect(page1.nextCursor).toEqual({
      date: "2026-01-04",
      transcript_id: "t3",
    });

    const page2 = applyPagination(
      rows,
      orderBy,
      { limit: 2, direction: "forward", cursor: page1.nextCursor },
      "transcript_id"
    );
    expect(page2.items.map((r) => r.date)).toEqual([
      "2026-01-03",
      "2026-01-02",
    ]);

    const page3 = applyPagination(
      rows,
      orderBy,
      { limit: 2, direction: "forward", cursor: page2.nextCursor },
      "transcript_id"
    );
    expect(page3.items.map((r) => r.date)).toEqual(["2026-01-01"]);
    // partial page: no further cursor
    expect(page3.nextCursor).toBeNull();
  });

  it.each(["ASC", "DESC"] as const)(
    "pages %s through equal object and missing/null values by id",
    (direction) => {
      const rows = [
        { transcript_id: "a", opts: { t: 0 } },
        { transcript_id: "b", opts: { t: 0 } },
        { transcript_id: "c", opts: { t: 0 } },
        { transcript_id: "d", opts: null },
        { transcript_id: "e" },
      ];
      const seen: unknown[] = [];
      let cursor: Record<string, unknown> | null | undefined;
      for (let i = 0; i < 5; i++) {
        const page = applyPagination(
          rows,
          { column: "opts", direction },
          { limit: 2, direction: "forward", cursor },
          "transcript_id"
        );
        seen.push(...page.items.map((r) => r.transcript_id));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect([...seen].sort()).toEqual(["a", "b", "c", "d", "e"]);
    }
  );

  it("pages through mixed numeric and text scores without repeating", () => {
    const rows = [2, 10, "11", "C", 3, "A"].map((score, i) => ({
      transcript_id: `t${i}`,
      score,
    }));
    const seen: unknown[] = [];
    let cursor: Record<string, unknown> | null | undefined;
    for (let i = 0; i < 6; i++) {
      const page = applyPagination(
        rows,
        { column: "score", direction: "ASC" },
        { limit: 2, direction: "forward", cursor },
        "transcript_id"
      );
      seen.push(...page.items.map((r) => r.score));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual([2, 3, 10, "11", "A", "C"]);
  });

  it("pages through NaN values without losing rows", () => {
    const rows = [3, Number.NaN, 1, Number.NaN, 2, null].map((score, i) => ({
      transcript_id: `t${i}`,
      score,
    }));
    const seen: unknown[] = [];
    let cursor: Record<string, unknown> | null | undefined;
    for (let i = 0; i < 6; i++) {
      const page = applyPagination(
        rows,
        { column: "score", direction: "ASC" },
        { limit: 2, direction: "forward", cursor },
        "transcript_id"
      );
      seen.push(...page.items.map((r) => r.transcript_id));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect([...seen].sort()).toEqual(["t0", "t1", "t2", "t3", "t4", "t5"]);
  });

  it("returns backward pages in forward order", () => {
    const back: Pagination = {
      limit: 2,
      direction: "backward",
      cursor: { date: "2026-01-02", transcript_id: "t1" },
    };
    const page = applyPagination(rows, orderBy, back, "transcript_id");
    expect(page.items.map((r) => r.date)).toEqual(["2026-01-04", "2026-01-03"]);
  });

  it("breaks date ties by id ascending", () => {
    const tied = [
      { transcript_id: "b", date: "2026-01-01" },
      { transcript_id: "a", date: "2026-01-01" },
      { transcript_id: "c", date: "2026-01-01" },
    ];
    const page1 = applyPagination(
      tied,
      orderBy,
      { limit: 2, direction: "forward" },
      "transcript_id"
    );
    expect(page1.items.map((r) => r.transcript_id)).toEqual(["a", "b"]);
    const page2 = applyPagination(
      tied,
      orderBy,
      { limit: 2, direction: "forward", cursor: page1.nextCursor },
      "transcript_id"
    );
    expect(page2.items.map((r) => r.transcript_id)).toEqual(["c"]);
  });
});
