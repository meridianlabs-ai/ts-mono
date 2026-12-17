import { describe, expect, it } from "vitest";

import { errorLine, errorType } from "./error";

describe("errorType", () => {
  it.each([
    ["RuntimeError('boom')", "RuntimeError"],
    ["CancelledError()", "CancelledError"],
    ["anyio.EndOfStream()", "anyio.EndOfStream"],
    [
      "Error code: 400 - {'error': {'message': 'prompt too long (130000 tokens)'}}",
      "Error",
    ],
    ["(no detail)", "Error"],
    ["timed out", "Error"],
    ["", "Error"],
    [undefined, "Error"],
  ])("reads %j as %j", (message, expected) => {
    expect(errorType(message)).toBe(expected);
  });
});

describe("errorLine", () => {
  it.each([
    ["RuntimeError('boom')", "RuntimeError: boom"],
    ['ValueError("it\'s bad")', "ValueError: it's bad"],
    ["OSError(2, 'No such file')", "OSError: 2, 'No such file'"],
    ["KeyError('a', 'b')", "KeyError: 'a', 'b'"],
    ["CancelledError()", "CancelledError"],
    [
      "Error code: 400 - {'error': 'too long (130000 tokens)'}",
      "Error code: 400 - {'error': 'too long (130000 tokens)'}",
    ],
    ["timed out", "timed out"],
    ["", "Error"],
    [undefined, "Error"],
  ])("reads %j as %j", (message, expected) => {
    expect(errorLine(message)).toBe(expected);
  });
});
