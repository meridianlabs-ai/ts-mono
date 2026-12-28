import type { RowData, SortingState } from "@tanstack/react-table";
import clsx from "clsx";
import {
  ReactElement,
  ReactNode,
  RefObject,
  useId,
  useRef,
  useState,
} from "react";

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
import { useProperty, useStatefulScrollPosition } from "@tsmono/react/hooks";

import { clock, dayOf, formatCount, plural, shortDay } from "../overview/calls";
import { Missing, StaleNote } from "../overview/OverviewTable";
import table from "../overview/Tables.module.css";
import { PageCount } from "../shell/pageCount";

import styles from "./ListPage.module.css";
import { arrange, CellKind, ListColumn } from "./rows";

interface ListPageProps<Row> {
  /**
   * Names the list among the app's lists, with what it lists: "calls",
   * "session/8/calls". The list's sort, filters and scroll position are
   * remembered under it, so they are as the reader left them on coming back
   * from a row's page.
   */
  id: string;
  /** Names the page for a screen reader; the tab says it for everyone else. */
  title: string;
  /** What the list holds, said to a screen reader after its name. */
  hint: string;
  /** Names the grid: what its rows are. */
  caption: string;
  /** The server's order, said after the name while no column sorts the rows. */
  order?: string;
  /** The rows the server holds, in its order; undefined until it has answered. */
  rows: readonly Row[] | undefined;
  columns: readonly ListColumn<Row>[];
  /** What tells one row from another, and stays the row's as others arrive. */
  rowId: (row: Row) => string;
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
  /** Said where the first answer failed: "Couldn't load the tasks." */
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
// A number is typed into a number box, which takes no list of them.
const NUMBER: UiOperator[] = [
  "=",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "between",
  "not between",
];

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
      : column.kind === "number" || column.kind === "duration"
        ? [...NUMBER, ...(column.filled ? [] : BLANK)]
        : undefined,
  },
});

// What a screen reader hears of the rows shown. It is said again when the
// reader sorts or filters, not for each row that arrives by itself.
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

const NO_SORT: SortingState = [];
const NO_FILTERS: Record<string, ColumnFilter> = {};

// How soon after the reader stops scrolling the place is remembered.
const SCROLL_SETTLE_MS = 150;

// Mounted once the grid has its rows, so that the grid's scrolling element
// exists and is as tall as it will be when the remembered place is put back.
const RememberScroll = ({
  id,
  scroller,
}: {
  id: string;
  scroller: RefObject<HTMLDivElement | null>;
}): null => {
  useStatefulScrollPosition(scroller, id, SCROLL_SETTLE_MS);
  return null;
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
  id,
  title,
  hint,
  caption,
  order,
  rows,
  columns,
  rowId,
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
  const [sorting, setSorting] = useProperty<SortingState>(id, "sorting", {
    defaultValue: NO_SORT,
  });
  const [filters, setFilters] = useProperty<Record<string, ColumnFilter>>(
    id,
    "filters",
    { defaultValue: NO_FILTERS }
  );
  const scroller = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState({ when: "", text: "" });
  // Whether the click being handled ends a selection of a row's text.
  const selecting = useRef(false);
  const filtering = Object.keys(filters).length > 0;

  const held = rows ?? [];
  const shown = arrange(held, columns, sorting, filters);
  const listed = held.length > 0;
  const hidden = shown.length < held.length;
  const count: Tally | undefined = !listed
    ? undefined
    : hidden
      ? {
          text: `Showing ${formatCount(shown.length)} of ${plural(held.length, one, what)}`,
        }
      : (tally ?? { text: plural(held.length, one, what) });

  const empty = filtering ? `No ${what} pass the column filters.` : none;

  // Also said again as the first rows arrive, or the last go: the words for
  // no rows are not left standing over a list that has some.
  const when = JSON.stringify([
    rows === undefined,
    shown.length === 0,
    sorting,
    filters,
  ]);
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
    setFilters(withFilter(filters, columnId, filterType, spec));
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
        {count && (
          <span className={styles.count} title={count.tip}>
            {count.text}
          </span>
        )}
        {count && filtering && (
          <button
            type="button"
            className={styles.clear}
            onClick={() => setFilters(NO_FILTERS)}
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
              scrollRef={scroller}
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
              ariaLabel={
                order === undefined || sorting.length > 0
                  ? caption
                  : `${caption}, ${order}`
              }
              statusText={said.text}
            />
            {rows !== undefined && (
              <RememberScroll id={id} scroller={scroller} />
            )}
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
    {what === "task" ? "task name" : what} hidden
  </span>
);

/** A name or an id, set as code is. */
export const Name = ({ children }: { children: ReactNode }): ReactElement => (
  <span className={styles.name}>{children}</span>
);
