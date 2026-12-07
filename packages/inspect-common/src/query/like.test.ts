import { describe, expect, it } from "vitest";

import { likeToRegExp } from "./like";

describe("likeToRegExp", () => {
  // SQLite and DuckDB count characters by code point, so `_` matches an
  // emoji that JavaScript stores as two UTF-16 units.
  it("matches one code point with `_`", () => {
    expect(likeToRegExp("_", false).test("\u{1F600}")).toBe(true);
    expect(likeToRegExp("a_b", true).test("A\u{1F600}B")).toBe(true);
    expect(likeToRegExp("__", false).test("\u{1F600}")).toBe(false);
  });
});
