// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { DataGrid } from "./DataGrid";
import type { SimpleRow as Row } from "./testFixtures";
import { simpleColumns as columns, simpleRows as rows } from "./testFixtures";

// Vitest globals aren't enabled in this app, so RTL's automatic afterEach
// cleanup never fires. Run it explicitly.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const grid = () => screen.getByRole("grid");

// The virtualizer renders no rows in jsdom, so these tests observe selection
// through the keyboard-nav data model (callbacks), not the DOM.
describe("DataGrid row selection", () => {
  test("controlled: arrow keys report the target row instead of self-mutating", () => {
    const onSelectedRowChange = vi.fn();
    render(
      <DataGrid<Row>
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        selectedRowId="r1"
        onSelectedRowChange={onSelectedRowChange}
        onRowActivate={() => {}}
      />
    );

    fireEvent.keyDown(grid(), { key: "ArrowDown" });
    expect(onSelectedRowChange).toHaveBeenCalledWith(rows[1]);

    // Still controlled by the unchanged selectedRowId prop: a second arrow
    // targets r2 again (a shadow-state grid would have advanced to r3).
    fireEvent.keyDown(grid(), { key: "ArrowDown" });
    expect(onSelectedRowChange).toHaveBeenLastCalledWith(rows[1]);
    expect(onSelectedRowChange).toHaveBeenCalledTimes(2);
  });

  test("controlled: Enter activates the row the prop says is selected", () => {
    const onRowActivate = vi.fn();
    render(
      <DataGrid<Row>
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        selectedRowId="r2"
        onSelectedRowChange={() => {}}
        onRowActivate={onRowActivate}
      />
    );

    fireEvent.keyDown(grid(), { key: "Enter" });
    expect(onRowActivate).toHaveBeenCalledWith(rows[1]);
  });

  test("uncontrolled: the grid advances its own selection", () => {
    const onRowActivate = vi.fn();
    render(
      <DataGrid<Row>
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        selectedRowId="r1"
        onRowActivate={onRowActivate}
      />
    );

    fireEvent.keyDown(grid(), { key: "ArrowDown" });
    fireEvent.keyDown(grid(), { key: "ArrowDown" });
    fireEvent.keyDown(grid(), { key: "Enter" });
    expect(onRowActivate).toHaveBeenCalledWith(rows[2]);
  });
});

describe("DataGrid open in new tab", () => {
  const hrefFor = (r: Row) => `/#/rows/${r.id}`;

  // jsdom doesn't implement window.focus (called to keep focus on the opener).
  beforeEach(() => {
    vi.spyOn(window, "focus").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each(["metaKey", "ctrlKey", "shiftKey"] as const)(
    "%s+Enter opens the selected row's href in a new tab",
    (modifier) => {
      const onRowActivate = vi.fn();
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      render(
        <DataGrid<Row>
          data={rows}
          columns={columns}
          getRowId={(r) => r.id}
          selectedRowId="r2"
          onSelectedRowChange={() => {}}
          onRowActivate={onRowActivate}
          getRowHref={hrefFor}
        />
      );

      fireEvent.keyDown(grid(), { key: "Enter", [modifier]: true });
      expect(open).toHaveBeenCalledWith(
        "/#/rows/r2",
        "_blank",
        expect.any(String)
      );
      expect(onRowActivate).not.toHaveBeenCalled();
    }
  );

  test("inside VS Code, cmd+Enter activates instead of opening a tab", () => {
    document.body.setAttribute("data-vscode-theme-kind", "vscode-dark");
    try {
      const onRowActivate = vi.fn();
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      render(
        <DataGrid<Row>
          data={rows}
          columns={columns}
          getRowId={(r) => r.id}
          selectedRowId="r2"
          onSelectedRowChange={() => {}}
          onRowActivate={onRowActivate}
          getRowHref={hrefFor}
        />
      );

      fireEvent.keyDown(grid(), { key: "Enter", metaKey: true });
      expect(open).not.toHaveBeenCalled();
      expect(onRowActivate).toHaveBeenCalledWith(rows[1]);
    } finally {
      document.body.removeAttribute("data-vscode-theme-kind");
    }
  });

  test("cmd+Enter falls back to activating a row with no href", () => {
    const onRowActivate = vi.fn();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(
      <DataGrid<Row>
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        selectedRowId="r2"
        onSelectedRowChange={() => {}}
        onRowActivate={onRowActivate}
        getRowHref={() => undefined}
      />
    );

    fireEvent.keyDown(grid(), { key: "Enter", metaKey: true });
    expect(open).not.toHaveBeenCalled();
    expect(onRowActivate).toHaveBeenCalledWith(rows[1]);
  });

  test("Enter on a link in a cell is left to the link, and Space opens no row", () => {
    // Give the grid a size, so that the virtualizer draws its rows.
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          const size = { inlineSize: 1000, blockSize: 600 };
          this.callback(
            [
              {
                target,
                contentRect: new DOMRectReadOnly(0, 0, 1000, 600),
                borderBoxSize: [size],
                contentBoxSize: [size],
                devicePixelContentBoxSize: [size],
              },
            ],
            this
          );
        }
        unobserve() {}
        disconnect() {}
      }
    );
    const onRowActivate = vi.fn();
    render(
      <DataGrid<Row>
        data={rows}
        columns={[
          {
            id: "linked",
            header: "Linked",
            accessorFn: (r) => r.id,
            cell: ({ row }) => (
              <a href="#elsewhere">Elsewhere {row.original.id}</a>
            ),
          },
        ]}
        getRowId={(r) => r.id}
        selectedRowId="r2"
        onSelectedRowChange={() => {}}
        onRowActivate={onRowActivate}
      />
    );
    // A link in the first row's cell, while the second row is the one selected.
    const link = screen.getByRole("link", { name: "Elsewhere r1" });

    // Not cancelled, so the browser follows the link; and no row opens.
    expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
    expect(onRowActivate).not.toHaveBeenCalled();
    // Space follows no link, and must not open the selected row instead.
    expect(fireEvent.keyDown(link, { key: " " })).toBe(false);
    expect(onRowActivate).not.toHaveBeenCalled();
  });
});
