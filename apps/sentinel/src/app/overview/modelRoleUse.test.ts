import { describe, expect, it } from "vitest";

import { formatTokens } from "./modelRoleUse";

describe("formatTokens", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1_000, "1K"],
    [1_049, "1K"],
    [1_050, "1.1K"],
    [12_345, "12.3K"],
    [88_012, "88K"],
    [99_949, "99.9K"],
    [99_950, "100K"],
    [123_456, "123K"],
    [999_499, "999K"],
    [999_500, "1M"],
    [41_234_567, "41.2M"],
    [999_950_000, "1B"],
    [1_500_000_000, "1.5B"],
  ])("writes %d as %s", (count, shown) => {
    expect(formatTokens(count)).toBe(shown);
  });
});
