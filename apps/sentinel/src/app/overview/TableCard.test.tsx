// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TableCard } from "./TableCard";

const renderCard = (
  rows: number | undefined,
  failing: boolean,
  note?: string
) =>
  render(
    <TableCard
      title="Things"
      hint="What the things are"
      rows={rows}
      failing={failing}
      unread="The things could not be read."
      none="There are no things."
      what="things"
      note={note}
    >
      <table />
    </TableCard>
  );

const card = () => screen.getByRole("region", { name: "Things" });

afterEach(cleanup);

describe("a card that holds one table of rows", () => {
  it("is busy, with its table, until the first answer", () => {
    renderCard(undefined, false);

    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(within(card()).getByRole("table")).toBeTruthy();
  });

  it("says the rows could not be read when the first answer fails, with no table", () => {
    renderCard(undefined, true);

    expect(card().getAttribute("aria-busy")).toBe("false");
    expect(
      within(card()).getByText("The things could not be read.")
    ).toBeTruthy();
    expect(within(card()).queryByRole("table")).toBeNull();
  });

  it("says there are none where the server lists none, with no table", () => {
    renderCard(0, false, "never said");

    expect(within(card()).getByText("There are no things.")).toBeTruthy();
    expect(within(card()).queryByRole("table")).toBeNull();
    expect(within(card()).queryByText("never said")).toBeNull();
  });

  it("shows the table and its note once there are rows", () => {
    renderCard(2, false, "The first 2 of 5 things.");

    expect(within(card()).getByRole("table")).toBeTruthy();
    expect(within(card()).getByText("The first 2 of 5 things.")).toBeTruthy();
    expect(within(card()).queryByText(/before the last update/)).toBeNull();
  });

  it("keeps the table, and says its rows are old, when an update fails", () => {
    renderCard(2, true);

    expect(within(card()).getByRole("table")).toBeTruthy();
    expect(
      within(card()).getByText(
        "These things are from before the last update failed."
      )
    ).toBeTruthy();
  });
});
