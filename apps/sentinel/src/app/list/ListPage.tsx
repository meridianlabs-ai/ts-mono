import type { RowData, SortingState } from "@tanstack/react-table";
import clsx from "clsx";
import { ReactElement, ReactNode, useId, useRef, useState } from "react";

import type {
  ColumnFilter,
  FilterSpec,
  FilterType,
  UiOperator,
} from "@tsmono/inspect-components/columnFilter";
import {
  DataGrid,
  type ExtendedColumnDef,
} from "@tsmono/inspect-components/dataGrid";

import { clock, dayOf, formatCount, plural, shortDay } from "../overview/calls";
import { Missing, StaleNote } from "../overview/OverviewTable";
import table from "../overview/Tables.module.css";
import { PageCount } from "../shell/pageCount";

import styles from "./ListPage.module.css";
import { arrange, CellKind, ListColumn } from "./rows";

interface ListPageProps<Row> {
  /** Names the page for a screen reader; the tab says it for everyone else. */
  title: string;
  /** What the list holds, said to a screen reader after its name. */
  hint: string;
  /** Names the grid: what its rows are, and their order. */
  caption: string;
  /** The rows the server holds, in its order; undefined until it has answered. */
  rows: readonly Row[] | undefined;
  columns: readonly ListColumn<Row>[];
  /** What tells one row from another, and stays the row's as others arrive. */
  rowId: (row: Row) => string;
  /** The page's own filter: the rows of those held that it shows. */
  pick?: (row: Row) => boolean;
  /** Names the choice the page's own filter is at, so a change of it is told. */
  picking?: string;
  /** Said in the grid where the page's own filter shows none. */
  nonePicked?: string;
  /** The page's own filter's control, shown in the footer before the count. */
  control?: ReactNode;
  /**
   * How to go to a row's own page, for a list whose rows open one, and where
   * that page is, which makes the row a link: undefined for a row with no
   * page. A list whose cells hold links of their own gives no `href`, as a
   * link can't hold another. The address is built from the app's routes,
   * never from a name.
   */
  opens?: {
    href?: (row: Row) => string | undefined;
    open: (row: Row) => void;
  };
  /** Whether the latest update failed. */
  failing: boolean;
  /** Said where the first answer failed: "The tasks could not be read." */
  unread: string;
  /** Said in place of the grid where the server has no rows. */
  none: string;
  /** What the rows are, in the plural: "calls". */
  what: string;
  /** What one row is: "call". */
  one: string;
  /**
   * Said in the footer in place of the plain count, "58 calls", while no
   * filter hides a row: where the rows are the latest of more, or of a known
   * number to come. `tip` says why, in a hover tip.
   */
  tally?: Tally;
  /** Set on the page, as for the colours of the chart's marks. */
  className?: string;
}

/** How many rows a list has, in words, and a hover tip saying why. */
export interface Tally {
  text: string;
  tip?: string;
}

const FILTER_TYPE: Record<CellKind, FilterType> = {
  text: "string",
  number: "number",
  time: "datetime",
  duration: "duration",
};

// What a column of a few fixed values is asked: the first is the one offered.
const ONE_OF: UiOperator[] = ["=", "!=", "in", "not in"];
const BLANK: UiOperator[] = ["is blank", "is not blank"];

// The least a column can be dragged to: room for a few letters and the
// header's sort and filter marks.
const MIN_WIDTH = 64;

const gridColumn = <Row extends RowData>(
  column: ListColumn<Row>
): ExtendedColumnDef<Row> => ({
  id: column.header,
  // The grid shows a header's own tip only on a rotated label.
  header: () => <span title={column.help}>{column.header}</span>,
  headerTitle: column.header,
  accessorFn: column.value,
  cell: ({ row }) => column.cell(row.original),
  titleValue: column.tip,
  size: column.width,
  minSize: MIN_WIDTH,
  flex: column.grow,
  meta: {
    filterable: true,
    filterType: FILTER_TYPE[column.kind],
    operators: column.choices
      ? [...ONE_OF, ...(column.filled ? [] : BLANK)]
      : undefined,
  },
});

// What a screen reader hears of the rows shown. It is said again only when
// the reader sorts or filters, as rows arrive by themselves every few seconds.
const statusOf = (
  loading: boolean,
  count: number,
  empty: string,
  sorting: SortingState
): string => {
  if (loading) return "Loading…";
  if (count === 0) return empty;
  const sorted = sorting
    .map((sort) => `${sort.id} ${sort.desc ? "descending" : "ascending"}`)
    .join(", ");
  return `${formatCount(count)} ${count === 1 ? "row" : "rows"}${sorted === "" ? "" : `, sorted by ${sorted}`}`;
};

const withFilter = (
  filters: Record<string, ColumnFilter>,
  columnId: string,
  filterType: FilterType,
  spec: FilterSpec | null
): Record<string, ColumnFilter> => {
  const rest = Object.entries(filters).filter(([id]) => id !== columnId);
  return Object.fromEntries(
    spec === null ? rest : [...rest, [columnId, { columnId, filterType, spec }]]
  );
};

// A click on a row opens nothing, where there is no page for a row.
const openNothing = (): void => undefined;

// Whether text of a row is selected. The click that ends a drag across a
// row's text is then not a click on the row, so that an id can be copied.
// Asked as the click begins: the grid takes the focus as it handles one.
const selectingInARow = (): boolean => {
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed) return false;
  if (selection.toString().trim() === "") return false;
  return selection.anchorNode?.parentElement?.closest('[role="row"]') != null;
};

/**
 * A page that is one list of rows the server holds, filling the window
 * under the top bar: the grid alone, with how many rows it has said in the
 * footer. It has no heading, as the trail says which page it is. A row opens
 * its own page where the list says where that is. A column's
 * header sorts by it and filters it; with neither, the rows are in the
 * server's order. Busy until the first answer, and saying so where that
 * answer failed, where there are no rows, and where the rows are from before
 * a failed update.
 */
export const ListPage = <Row extends RowData>({
  title,
  hint,
  caption,
  rows,
  columns,
  rowId,
  pick,
  picking,
  nonePicked,
  control,
  opens,
  failing,
  unread,
  none,
  what,
  one,
  tally,
  className,
}: ListPageProps<Row>): ReactElement => {
  const hintId = useId();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filters, setFilters] = useState<Record<string, ColumnFilter>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState({ when: "", text: "" });
  // Whether the click being handled ends a selection of a row's text.
  const selecting = useRef(false);
  const filtering = Object.keys(filters).length > 0;

  const held = rows ?? [];
  const picked = pick ? held.filter(pick) : held;
  const shown = arrange(picked, columns, sorting, filters);
  const listed = held.length > 0;
  const hidden = shown.length < held.length;
  const count: Tally | undefined = !listed
    ? undefined
    : hidden
      ? {
          text: `Showing ${formatCount(shown.length)} of ${plural(held.length, one, what)}`,
        }
      : (tally ?? { text: plural(held.length, one, what) });

  const empty = !filtering
    ? (nonePicked ?? none)
    : picked.length === 0 && nonePicked !== undefined
      ? nonePicked
      : picked.length < held.length
        ? `No ${what} pass both the choice below and the column filters.`
        : `No ${what} pass the column filters.`;

  const when = JSON.stringify([rows === undefined, sorting, filters, picking]);
  if (said.when !== when) {
    setSaid({
      when,
      text: statusOf(rows === undefined, shown.length, empty, sorting),
    });
  }

  const changeFilter = (
    columnId: string,
    filterType: FilterType,
    spec: FilterSpec | null
  ): void => {
    setFilters((before) => withFilter(before, columnId, filterType, spec));
  };

  return (
    <section
      className={clsx(styles.page, className)}
      aria-label={title}
      aria-describedby={hintId}
      aria-busy={rows === undefined && !failing}
    >
      <p id={hintId} className="visually-hidden">
        {hint}
      </p>
      <PageCount>
        {listed && control}
        {count && (
          <span className={styles.count} title={count.tip}>
            {count.text}
          </span>
        )}
        {count && filtering && (
          <button
            type="button"
            className={styles.clear}
            onClick={() => setFilters({})}
          >
            Clear filters
          </button>
        )}
      </PageCount>
      {rows === undefined && failing ? (
        <p className={clsx(table.message, styles.message)}>{unread}</p>
      ) : rows?.length === 0 ? (
        <p className={clsx(table.message, styles.message)}>{none}</p>
      ) : (
        <>
          {listed && failing && <StaleNote what={what} />}
          <div
            className={clsx(
              styles.grid,
              opens && (opens.href ? styles.links : styles.opens),
              listed && failing && styles.stale
            )}
            onClickCapture={() => {
              selecting.current = selectingInARow();
            }}
            onKeyDownCapture={() => {
              selecting.current = false;
            }}
          >
            <DataGrid<Row>
              data={shown}
              columns={columns.map(gridColumn)}
              getRowId={rowId}
              sorting={sorting}
              onSortingChange={setSorting}
              columnFilters={filters}
              onColumnFilterChange={changeFilter}
              onRowActivate={
                opens
                  ? (row) => {
                      if (!selecting.current) opens.open(row);
                    }
                  : openNothing
              }
              getRowHref={opens?.href}
              filterSuggestions={[
                ...(columns.find((column) => column.header === open)?.choices ??
                  []),
              ]}
              onFilterOpenChange={setOpen}
              loading={rows === undefined}
              emptyMessage={empty}
              ariaLabel={caption}
              statusText={said.text}
            />
          </div>
        </>
      )}
    </section>
  );
};

/** A count, or a dash where there is none. */
export const Figure = ({ value }: { value: number | null }): ReactElement =>
  value === null ? <Missing /> : <span>{formatCount(value)}</span>;

/** A day and a clock time to the second, or a dash where there is none. */
export const Time = ({ at }: { at: number | null }): ReactElement =>
  at === null ? (
    <Missing />
  ) : (
    <span className={styles.time}>
      <span className={styles.day}>{shortDay(at)}</span> {clock(at, true)}
    </span>
  );

/** A time's hover tip: its day with the year, and the time to the second. */
export const timeTip = (at: number | null): string | undefined =>
  at === null ? undefined : `${dayOf(at)} ${clock(at, true)}`;

/** Said in place of a name or an id the server did not send. */
export const NotShown = ({
  what,
  why,
}: {
  what: string;
  why: string;
}): ReactElement => (
  <span className={styles.notShown} title={why}>
    {what} not shown
  </span>
);

/** A name or an id, set as code is. */
export const Name = ({ children }: { children: ReactNode }): ReactElement => (
  <span className={styles.name}>{children}</span>
);
