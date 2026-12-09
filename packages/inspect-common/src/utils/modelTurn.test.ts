import { describe, expect, it } from "vitest";

import {
  testChatCompletionChoice,
  testModelEvent,
  testModelOutput,
} from "../testing";

import { modelCallAddsNoTurn } from "./modelTurn";

const empty = testModelOutput({ choices: [] });
const withMessage = testModelOutput({ choices: [testChatCompletionChoice()] });

describe("modelCallAddsNoTurn", () => {
  it("is true for a call with no message outside the agent's turns", () => {
    for (const origin of ["compaction", "scorer", "sentinel"]) {
      expect(
        modelCallAddsNoTurn(testModelEvent({ origin, output: empty }))
      ).toBe(true);
    }
  });

  it("is false for an agent turn, a utility request, a call with a message, or no origin", () => {
    for (const origin of ["agent", "utility"]) {
      expect(
        modelCallAddsNoTurn(testModelEvent({ origin, output: empty }))
      ).toBe(false);
    }
    expect(modelCallAddsNoTurn(testModelEvent({ output: empty }))).toBe(false);
    expect(
      modelCallAddsNoTurn(
        testModelEvent({ origin: "compaction", output: withMessage })
      )
    ).toBe(false);
  });
});
