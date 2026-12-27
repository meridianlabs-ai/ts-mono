// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { ReactElement, ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComponentStateProvider } from "@tsmono/react/state";

import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { createComponentState } from "../shell/componentState";
import { PageCountSlot } from "../shell/pageCount";

import { ListPage, type Tally } from "./ListPage";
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
  {
    header: "Took",
    kind: "duration",
    value: (thing) => thing.size,
    cell: () => null,
    filled: true,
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
  tally?: Tally;
  opens?: { href: (thing: Thing) => string; open: (thing: Thing) => void };
}

// The page with the footer its count is shown in, as the app frames it.
const Framed = ({ children }: { children: ReactNode }): ReactElement => {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [remembered] = useState(createComponentState);
  return (
    <ComponentStateProvider hooks={remembered}>
      <PageCountSlot value={slot}>{children}</PageCountSlot>
      <footer ref={setSlot} />
    </ComponentStateProvider>
  );
};

const list = (rows: Thing[] | undefined, options: Options = {}) => (
  <Framed>
    <ListPage
      id="things"
      title="Things"
      hint="What the things are"
      caption="Things"
      order="newest first"
      rows={rows}
      columns={COLUMNS}
      rowId={(thing) => String(thing.number)}
      failing={options.failing ?? false}
      unread="Couldn't load the things."
      none="There are no things."
      what="things"
      one="thing"
      tally={options.tally}
      opens={options.opens}
    />
  </Framed>
);

const page = () => screen.getByRole("region", { name: "Things" });
const grid = () => within(page()).getByRole("grid");
const names = () =>
  within(grid())
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("gridcell")[0]?.textContent);
const count = () => screen.getByRole("contentinfo").textContent;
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
    expect(within(page()).getByText("Couldn't load the things.")).toBeTruthy();
    expect(within(page()).queryByRole("grid")).toBeNull();
  });

  it("says there are none where the server lists none, with no grid and no count", () => {
    render(list([], { tally: { text: "never said" } }));

    expect(within(page()).getByText("There are no things.")).toBeTruthy();
    expect(within(page()).queryByRole("grid")).toBeNull();
    expect(count()).toBe("");
  });

  it("has no heading, as its tab says which page it is, and is named and described for a screen reader", () => {
    render(list(THINGS));

    expect(screen.queryByRole("heading")).toBeNull();
    expect(page().getAttribute("aria-describedby")).toBe(
      screen.getByText("What the things are").id
    );
    expect(grid().getAttribute("aria-label")).toBe("Things, newest first");
  });

  it("says how many rows it has in the footer, and nothing above the grid", () => {
    render(list(THINGS));

    expect(count()).toBe("3 things");
    expect(page().firstElementChild?.nextElementSibling?.contains(grid())).toBe(
      true
    );
  });

  it("says one row as one", () => {
    render(list(THINGS.slice(0, 1)));
    expect(count()).toBe("1 thing");
  });

  it("says what the page gives in place of the plain count, with why in a tip", () => {
    render(
      list(THINGS, {
        tally: {
          text: "Latest 3 of 5 things",
          tip: "Only the latest are kept.",
        },
      })
    );
    expect(count()).toBe("Latest 3 of 5 things");
    expect(screen.getByText("Latest 3 of 5 things").title).toBe(
      "Only the latest are kept."
    );
  });

  it("shows no count with no rows", () => {
    render(list([]));
    expect(count()).toBe("");
    cleanup();

    render(list(undefined));
    expect(count()).toBe("");
  });

  it("keeps the rows, and says they are old, when an update fails", () => {
    render(list(THINGS, { failing: true }));

    expect(names()).toEqual(["pear", "apple", "plum"]);
    expect(
      within(page()).getByText(
        "These things may be out of date: the last update failed."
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

describe("a list's rows", () => {
  const dataRows = () => within(grid()).getAllByRole("row").slice(1);

  it("open nothing, and are no links, unless the list says where a row's page is", () => {
    render(list(THINGS));

    fireEvent.click(dataRows()[0]!);

    expect(dataRows().map((row) => row.getAttribute("href"))).toEqual([
      null,
      null,
      null,
    ]);
    expect(grid().parentElement?.classList.contains(styles.opens)).toBe(false);
  });

  it("each open their own page where the list says where it is", () => {
    const open = vi.fn();
    render(
      list(THINGS, {
        opens: { href: (thing) => `#/things/${thing.number}`, open },
      })
    );

    expect(dataRows().map((row) => row.getAttribute("href"))).toEqual([
      "#/things/3",
      "#/things/2",
      "#/things/1",
    ]);
    expect(grid().parentElement?.classList.contains(styles.links)).toBe(true);

    fireEvent.click(dataRows()[1]!);

    expect(open).toHaveBeenCalledExactlyOnceWith(THINGS[1]);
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

describe("what a list tells a screen reader of its rows", () => {
  const said = () => within(grid()).getByRole("status").textContent;

  it("is said again when the reader sorts or filters, and not as rows arrive", () => {
    const fig = { number: 4, name: "fig", size: 9 };
    const { rerender } = render(list(THINGS));
    expect(said()).toBe("3 rows");

    rerender(list([fig, ...THINGS]));
    expect(said()).toBe("3 rows");

    sortBy("Name");
    expect(said()).toBe("4 rows, sorted by Name ascending");

    rerender(list([{ number: 5, name: "kiwi", size: 9 }, fig, ...THINGS]));
    expect(said()).toBe("4 rows, sorted by Name ascending");

    filterSize("9");
    expect(said()).toBe("3 rows, sorted by Name ascending");
  });

  it("says the rows that arrive in a list that had none", () => {
    const { rerender } = render(list([]));
    expect(screen.getByText("There are no things.")).toBeTruthy();

    rerender(list(THINGS));
    expect(said()).toBe("3 rows");
  });

  it("names the grid with the server's order only until the reader sorts it", () => {
    render(list(THINGS));
    expect(grid().getAttribute("aria-label")).toBe("Things, newest first");

    sortBy("Name");
    expect(grid().getAttribute("aria-label")).toBe("Things");
  });

  it("says the first rows once they have loaded", () => {
    const { rerender } = render(list(undefined));
    expect(said()).toBe("Loading…");

    rerender(list(THINGS));
    expect(said()).toBe("3 rows");
  });
});

describe("a column of a few fixed values", () => {
  it("is asked whether a row's is one of them, which its filter offers to pick from", () => {
    render(
      <Framed>
        <ListPage
          id="things"
          title="Things"
          hint="What the things are"
          caption="Things"
          rows={THINGS}
          columns={[
            {
              header: "Kind",
              kind: "text",
              value: (thing) => (thing.size === null ? null : "sized"),
              cell: () => null,
              choices: ["sized", "odd"],
              width: 100,
            },
            {
              header: "Fruit",
              kind: "text",
              value: () => "yes",
              cell: () => null,
              choices: ["yes"],
              filled: true,
              width: 100,
            },
          ]}
          rowId={(thing) => String(thing.number)}
          failing={false}
          unread=""
          none=""
          what="things"
          one="thing"
        />
      </Framed>
    );
    const operators = () =>
      [
        ...screen.getByLabelText<HTMLSelectElement>("Filter operator").options,
      ].map((option) => option.value);

    fireEvent.click(
      within(header("Kind")).getByRole("button", { name: "Filter Kind" })
    );
    expect(operators()).toEqual([
      "=",
      "!=",
      "in",
      "not in",
      "is blank",
      "is not blank",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Show all options" }));
    expect(
      within(screen.getByRole("listbox"))
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["sized", "odd"]);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    // a column where every row has a value isn't asked for blank ones
    fireEvent.click(
      within(header("Fruit")).getByRole("button", { name: "Filter Fruit" })
    );
    expect(operators()).toEqual(["=", "!=", "in", "not in"]);
  });
});

describe("a column of numbers", () => {
  it("is asked only what a number box can answer, and for blank ones where a row may have none", () => {
    render(list(THINGS));

    fireEvent.click(
      within(header("Size")).getByRole("button", { name: "Filter Size" })
    );

    expect(
      [
        ...screen.getByLabelText<HTMLSelectElement>("Filter operator").options,
      ].map((option) => option.value)
    ).toEqual([
      "=",
      "!=",
      "<",
      "<=",
      ">",
      ">=",
      "between",
      "not between",
      "is blank",
      "is not blank",
    ]);
  });

  it("is asked the same of a column of durations, without blank ones where every row has one", () => {
    render(list(THINGS));

    fireEvent.click(
      within(header("Took")).getByRole("button", { name: "Filter Took" })
    );

    expect(
      [
        ...screen.getByLabelText<HTMLSelectElement>("Filter operator").options,
      ].map((option) => option.value)
    ).toEqual(["=", "!=", "<", "<=", ">", ">=", "between", "not between"]);
  });
});

describe("a list's filters", () => {
  it("says how many are showing in place of the tally where a filter hides some, and clears the filter", () => {
    render(list(THINGS, { tally: { text: "Latest 3 of 5 things" } }));

    // the editor opens on "equals" for a number
    filterSize("9");
    expect(names()).toEqual(["pear"]);
    expect(count()).toBe("Showing 1 of 3 thingsClear filters");

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(names()).toEqual(["pear", "apple", "plum"]);
    expect(count()).toBe("Latest 3 of 5 things");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("offers to clear the filters only beside a count", () => {
    const { rerender } = render(list(THINGS));
    filterSize("9");
    expect(count()).toBe("Showing 1 of 3 thingsClear filters");

    // no rows held: no count, so no link standing alone in the footer
    rerender(list([]));
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();

    // the filter is still set when rows come back, and the link with it
    rerender(list(THINGS));
    expect(count()).toBe("Showing 1 of 3 thingsClear filters");
  });

  it("keeps a column's filter when the server next answers", () => {
    const { rerender } = render(list(THINGS));
    filterSize("9");
    expect(names()).toEqual(["pear"]);

    rerender(list([{ number: 4, name: "fig", size: 9 }, ...THINGS]));

    expect(names()).toEqual(["fig", "pear"]);
    expect(count()).toContain("Showing 2 of 4 things");
  });

  it("says no row passes the column filters where they hide every one", () => {
    render(list(THINGS));

    filterSize("50");

    // not the grid's announcement alone, which nobody sees
    expect(
      within(grid())
        .getAllByText("No things pass the column filters.")
        .filter((said) => said.closest('[role="status"]') === null)
    ).toHaveLength(1);
  });
});
