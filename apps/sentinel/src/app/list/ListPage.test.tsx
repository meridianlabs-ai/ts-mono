// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ImmediateResizeObserver, stubLayout } from "../../test/resize";

import { ListPage } from "./ListPage";
import styles from "./ListPage.module.css";
import type { ListColumn } from "./rows";

interface Thing {
  number: number;
  name: string;
  size: number | null;
}

const COLUMNS: ListColumn<Thing>[] = [
  {
    header: "Name",
    help: "What the thing is called",
    kind: "text",
    value: (thing) => thing.name,
    cell: (thing) => thing.name,
    width: 100,
  },
  {
    header: "Size",
    kind: "number",
    value: (thing) => thing.size,
    cell: (thing) => (thing.size === null ? "none" : `${thing.size} units`),
    width: 100,
  },
];

const THINGS: Thing[] = [
  { number: 3, name: "pear", size: 9 },
  { number: 2, name: "apple", size: null },
  { number: 1, name: "plum", size: 100 },
];

interface Options {
  failing?: boolean;
  note?: string;
  control?: ReactNode;
  pick?: (thing: Thing) => boolean;
}

const list = (rows: Thing[] | undefined, options: Options = {}) => (
  <ListPage
    title="Things"
    hint="What the things are"
    caption="Things, newest first"
    rows={rows}
    columns={COLUMNS}
    rowId={(thing) => String(thing.number)}
    failing={options.failing ?? false}
    unread="The things could not be read."
    none="There are no things."
    nonePicked="No big things among these things."
    what="things"
    note={options.note}
    control={options.control}
    pick={options.pick}
  />
);

const page = () => screen.getByRole("region", { name: "Things" });
const grid = () => within(page()).getByRole("grid");
const names = () =>
  within(grid())
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("gridcell")[0]?.textContent);
const bar = () => page().querySelector(`.${styles.bar}`);
const header = (name: string): HTMLElement => {
  const found = within(grid())
    .getAllByRole("columnheader")
    .find((cell) => cell.textContent.trim() === name);
  if (!found) throw new Error(`no column ${name}`);
  return found;
};
const sortBy = (name: string) =>
  fireEvent.click(within(header(name)).getByRole("button", { name }));

const filterSize = (value: string) => {
  fireEvent.click(
    within(header("Size")).getByRole("button", { name: "Filter Size" })
  );
  fireEvent.change(screen.getByLabelText("Filter value"), {
    target: { value },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  stubLayout();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a page that is one list of rows", () => {
  it("is busy, with its grid, until the first answer", () => {
    render(list(undefined));

    expect(page().getAttribute("aria-busy")).toBe("true");
    expect(grid().getAttribute("aria-busy")).toBe("true");
  });

  it("says the rows could not be read when the first answer fails, with no grid", () => {
    render(list(undefined, { failing: true }));

    expect(page().getAttribute("aria-busy")).toBe("false");
    expect(
      within(page()).getByText("The things could not be read.")
    ).toBeTruthy();
    expect(within(page()).queryByRole("grid")).toBeNull();
  });

  it("says there are none where the server lists none, with no grid and no bar", () => {
    render(list([], { note: "never said" }));

    expect(within(page()).getByText("There are no things.")).toBeTruthy();
    expect(within(page()).queryByRole("grid")).toBeNull();
    expect(bar()).toBeNull();
  });

  it("has no heading, as its tab says which page it is, and is named and described for a screen reader", () => {
    render(list(THINGS));

    expect(screen.queryByRole("heading")).toBeNull();
    expect(page().getAttribute("aria-describedby")).toBe(
      screen.getByText("What the things are").id
    );
    expect(grid().getAttribute("aria-label")).toBe("Things, newest first");
  });

  it("shows no bar where there is neither a count nor a control to show", () => {
    render(list(THINGS));

    expect(bar()).toBeNull();
  });

  it("shows the bar for a count alone, and for a control alone", () => {
    render(list(THINGS, { note: "The latest 3 of 5 things." }));
    expect(bar()?.textContent).toBe("The latest 3 of 5 things.");
    cleanup();

    render(list(THINGS, { control: <button type="button">Show</button> }));
    expect(bar()?.textContent).toBe("Show");
  });

  it("keeps the rows, and says they are old, when an update fails", () => {
    render(list(THINGS, { failing: true }));

    expect(names()).toEqual(["pear", "apple", "plum"]);
    expect(
      within(page()).getByText(
        "These things are from before the last update failed."
      )
    ).toBeTruthy();
  });

  it("gives a column's help as a hover tip on its header", () => {
    render(list(THINGS));

    expect(
      within(header("Name")).getByTitle("What the thing is called")
    ).toBeTruthy();
  });
});

describe("a list's order", () => {
  it("is the server's until a header is clicked, then that column's, by its real value", () => {
    render(list(THINGS));
    expect(names()).toEqual(["pear", "apple", "plum"]);

    sortBy("Size");
    // 9 before 100, though "100 units" comes first as text; none is last
    expect(names()).toEqual(["pear", "plum", "apple"]);
    expect(header("Size").getAttribute("aria-sort")).toBe("ascending");

    sortBy("Size");
    expect(names()).toEqual(["plum", "pear", "apple"]);

    sortBy("Size");
    expect(names()).toEqual(["pear", "apple", "plum"]);
    expect(header("Size").getAttribute("aria-sort")).toBe("none");
  });

  it("stays as chosen when the server next answers, with the new rows in their places", () => {
    const { rerender } = render(list(THINGS));
    sortBy("Size");

    rerender(
      list([
        { number: 4, name: "fig", size: 50 },
        ...THINGS.map((thing) =>
          thing.name === "pear" ? { ...thing, size: 200 } : thing
        ),
      ])
    );

    expect(names()).toEqual(["fig", "plum", "pear", "apple"]);
    expect(header("Size").getAttribute("aria-sort")).toBe("ascending");
  });

  it("keeps the server's order across an answer while nothing sorts", () => {
    const { rerender } = render(list(THINGS));

    rerender(list([{ number: 4, name: "fig", size: 50 }, ...THINGS]));

    expect(names()).toEqual(["fig", "pear", "apple", "plum"]);
  });
});

describe("a list's filters", () => {
  const big = (thing: Thing) => thing.size !== null && thing.size > 5;

  it("says how many are showing where the page's own filter hides some", () => {
    render(list(THINGS, { pick: big, note: "The latest 3 of 5 things." }));

    expect(names()).toEqual(["pear", "plum"]);
    expect(bar()?.textContent).toBe(
      "Showing 2 of 3 things. The latest 3 of 5 things."
    );
  });

  it("filters a column, with the page's own filter, and clears the column's", () => {
    render(list(THINGS, { pick: big }));

    filterSize("50");
    // the editor opens on "equals" for a number; none equals 50
    expect(names()).toEqual([]);
    expect(
      within(grid()).getAllByText("No things pass the column filters.")
    ).not.toHaveLength(0);
    expect(bar()?.textContent).toContain("Showing 0 of 3 things.");

    fireEvent.click(
      within(page()).getByRole("button", { name: "Clear column filters" })
    );
    expect(names()).toEqual(["pear", "plum"]);
    expect(
      within(page()).queryByRole("button", { name: "Clear column filters" })
    ).toBeNull();
  });

  it("keeps a column's filter when the server next answers", () => {
    const { rerender } = render(list(THINGS));
    filterSize("9");
    expect(names()).toEqual(["pear"]);

    rerender(list([{ number: 4, name: "fig", size: 9 }, ...THINGS]));

    expect(names()).toEqual(["fig", "pear"]);
    expect(bar()?.textContent).toContain("Showing 2 of 4 things.");
  });

  it("says what the page's own filter found none of", () => {
    render(list(THINGS, { pick: () => false }));

    expect(
      within(grid()).getAllByText("No big things among these things.")
    ).not.toHaveLength(0);
  });
});
