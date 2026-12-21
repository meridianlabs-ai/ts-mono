import { describe, expect, it } from "vitest";

import { formatBytes, formatSeconds, show } from "./settings";

describe("formatSeconds", () => {
  it.each([
    [0, "0s"],
    [0.5, "0.5s"],
    [15, "15s"],
    [90, "90s"],
    [300, "5m"],
    [600.0, "10m"],
    [3600, "1h"],
    [5400, "90m"],
    [86400, "1d"],
    [90000, "25h"],
    [2592000, "30d"],
    [86401, "86401s"],
  ])("writes %s seconds as %s", (seconds, text) => {
    expect(formatSeconds(seconds)).toBe(text);
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 bytes"],
    [1, "1 byte"],
    [1000, "1000 bytes"],
    [1024, "1 KiB"],
    [1536, "1536 bytes"],
    [1572864, "1536 KiB"],
    [67108864, "64 MiB"],
    [2 ** 30, "1 GiB"],
    [3 * 2 ** 31, "6 GiB"],
  ])("writes %s bytes as %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe("show", () => {
  it.each([
    [1, "seconds", "1 second"],
    [300, "seconds", "300 seconds"],
    [1, "bytes", "1 byte"],
    [67108864, "bytes", "67108864 bytes"],
  ] as const)("titles %s %s as %s", (value, unit, title) => {
    expect(show(value, false, unit).title).toBe(title);
  });
});
