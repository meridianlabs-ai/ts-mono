import { expect, it } from "vitest";

import { formatElapsed } from "./elapsed";

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;

it.each([
  [NaN, undefined],
  [Infinity, undefined],
  [-5 * S, "0s"],
  [0, "0s"],
  [2.9 * S, "2s"],
  [59 * S, "59s"],
  [61 * S, "1m"],
  [59 * M + 59 * S, "59m"],
  [H, "1h 0m"],
  [4 * H + 7 * M, "4h 7m"],
  [3 * D + 4 * H + 59 * M, "3d 4h"],
])("formats %s ms as %s", (ms, expected) => {
  expect(formatElapsed(ms)).toBe(expected);
});
