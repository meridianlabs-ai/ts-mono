import { describe, expect, it } from "vitest";

import type { ApprovalEvent } from "@tsmono/inspect-common/types";

import { personNote } from "./ApprovalEventView";

const base: ApprovalEvent = {
  event: "approval",
  message: "",
  call: { id: "c1", function: "bash", arguments: {}, type: "function" },
  approver: "human",
  decision: "approve",
  timestamp: "2026-11-30T00:00:00+00:00",
  working_start: 0,
};

const approval = (fields: Partial<ApprovalEvent>): ApprovalEvent => ({
  ...base,
  ...fields,
});

describe("personNote", () => {
  it("names where a person answered", () => {
    const human = {
      surface: "console",
      asked: "2026-11-30T00:00:00+00:00",
      answered: "2026-11-30T00:00:05+00:00",
    };
    expect(personNote(approval({ human }))).toBe(
      "a person answered at the console"
    );
  });

  it("says nothing for an approver named human without the record", () => {
    // the name and explanation are the approver's own choice
    expect(
      personNote(
        approval({ approver: "human", explanation: "Human operator approved." })
      )
    ).toBeUndefined();
  });
});
