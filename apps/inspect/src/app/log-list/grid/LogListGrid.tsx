import type { SortingState } from "@tanstack/react-table";
import clsx from "clsx";
import {
  FC,
  KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";

import type { Condition, OrderByModel } from "@tsmono/inspect-common/query";
import type {
  ColumnFilter,
  FilterSpec,
  FilterType,
} from "@tsmono/inspect-components/columnFilter";
import {
  buildSearchIndex,
  DataGrid,
  findMatches,
  rowSearchText,
} from "@tsmono/inspect-components/dataGrid";
import { FindBandUI, useFindBandShortcut } from "@tsmono/react/components";
import { useProperty, useUnmount } from "@tsmono/react/hooks";

import { useLogsListing } from "../../../state/hooks";
import { toFullUrlMaybe } from "../../routing/url";
import gridStyles from "../../shared/gridCells.module.css";
import {
  useLogsListingMatches,
  type LogsListingDescriptor,
} from "../listing/useLogsListingQuery";

import {
  useLogListColumns,
  type LogDataColumns,
  type LogListMode,
  type ScoresViewMode,
} from "./columns/hooks";
import { LogListRow } from "./columns/types";

interface LogListGridProps {
  /** Display rows from `useLogListData` (folders pinned, files
   *  filtered+sorted). */
  rows: LogListRow[];
  /** Pre-filter row count (drives the empty-state loading indicator, which
   *  shouldn't show when filters merely matched nothing). */
  totalRowCount: number;
  /** The sorting/filters the rows were produced under (controlled DataGrid
   *  state; changes persist via `setGridState`). */
  sorting: SortingState;
  columnFilters?: Record<string, ColumnFilter>;
  /** The compiled query inputs the rows were produced under (from
   *  `useLogListData`) — the find band's match query runs under the same
   *  ones rather than re-deriving them. */
  filter?: Condition;
  orderBy?: OrderByModel[];
  // Identifies the data scope of the current view (mode + directory).
  // LogsPanel keys this component on it, so switching scope (folder/tasks)
  // gets a fresh grid: scroll, selection, and find state reset together.
  // `undefined` means logDir is still hydrating.
  scopeKey?: string;
  mode?: LogListMode;
  /** The listing is still being brought up to date (drives the empty-state
   *  loading indicator). */
  busy: boolean;
  /** The listing source the rows were queried from — the find band runs its
   *  match query against the same universe (so matches cover rows beyond
   *  the loaded page once the listing paginates). */
  listing: LogsListingDescriptor<LogListRow>;
  /** The scope's data-dependent columns, from the same overview LogsPanel
   *  builds its picker from. */
  dataColumns: LogDataColumns | undefined;
}

export const LogListGrid: FC<LogListGridProps> = ({
  rows,
  totalRowCount,
  sorting,
  columnFilters,
  filter,
  orderBy,
  scopeKey,
  mode = "logs",
  busy,
  listing,
  dataColumns,
}) => {
  const { gridStateByScope, patchGridState } = useLogsListing();

  const navigate = useNavigate();

  // Read the same shared view-mode property LogsPanel writes to, so the
  // grid's column set always matches the picker's current selection.
  const [scoresViewMode] = useProperty<ScoresViewMode>(
    "log-list-scores-view",
    "mode",
    { defaultValue: "by-metric" }
  );
  const {
    columns,
    visibility,
    getValue,
    getComparator,
    getFilterType,
    accessorsKey,
  } = useLogListColumns(mode, dataColumns, scoresViewMode);

  const handleRowActivate = useCallback(
    (row: LogListRow) => {
      if (row.url) navigate(row.url);
    },
    [navigate]
  );

  // Per-scope persisted column widths.
  const columnSizing = useMemo(
    () => (scopeKey ? gridStateByScope[scopeKey]?.columnSizing : undefined),
    [gridStateByScope, scopeKey]
  );

  // Per-scope persisted column order (drag-to-reorder).
  const columnOrder = useMemo(
    () => (scopeKey ? gridStateByScope[scopeKey]?.columnOrder : undefined),
    [gridStateByScope, scopeKey]
  );

  // Per-scope persisted row selection — restored on remount (e.g. after
  // navigating into a log and back) so the highlight and the arrow-key
  // anchor survive, matching the prior AG grid.
  const persistedSelectedId = useMemo(
    () => (scopeKey ? gridStateByScope[scopeKey]?.selectedRowId : undefined),
    [gridStateByScope, scopeKey]
  );

  const handleSortingChange = useCallback(
    (next: SortingState) => {
      if (scopeKey) patchGridState(scopeKey, { sorting: next });
    },
    [scopeKey, patchGridState]
  );

  const handleColumnFilterChange = useCallback(
    (columnId: string, filterType: FilterType, spec: FilterSpec | null) => {
      if (!scopeKey) return;
      const next: Record<string, ColumnFilter> = { ...columnFilters };
      if (spec === null) {
        delete next[columnId];
      } else {
        next[columnId] = { columnId, filterType, spec };
      }
      patchGridState(scopeKey, { columnFilters: next });
    },
    [scopeKey, patchGridState, columnFilters]
  );

  const handleColumnSizingChange = useCallback(
    (next: Record<string, number>) => {
      if (scopeKey) patchGridState(scopeKey, { columnSizing: next });
    },
    [scopeKey, patchGridState]
  );

  const handleColumnOrderChange = useCallback(
    (next: string[]) => {
      if (scopeKey) patchGridState(scopeKey, { columnOrder: next });
    },
    [scopeKey, patchGridState]
  );

  const persistSelectedId = useCallback(
    (id: string | undefined) => {
      if (scopeKey) patchGridState(scopeKey, { selectedRowId: id });
    },
    [scopeKey, patchGridState]
  );

  // An explicit row selection disarms the find band's match (see `armedMatchId`
  // below) so the stale match can't clobber the user's click.
  const [matchDisarmed, setMatchDisarmed] = useState(false);

  const handleSelectedRowChange = useCallback(
    (row: LogListRow) => {
      setMatchDisarmed(true);
      persistSelectedId(row.id);
    },
    [persistSelectedId]
  );

  // Find (Cmd/Ctrl+F) — data-level search so matches include rows outside
  // the virtualized window. The active match drives `selectedRowId`, which
  // the DataGrid keeps scrolled into view.
  const [showFind, setShowFind] = useState(false);
  const [findTerm, setFindTerm] = useState("");
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);

  const searchColumns = useMemo(
    () => columns.filter((col) => col.id !== undefined && visibility[col.id]),
    [columns, visibility]
  );
  const searchKey = useMemo(
    () => searchColumns.map((col) => col.id ?? ""),
    [searchColumns]
  );
  const rowText = useCallback(
    (row: LogListRow) => rowSearchText(row, searchColumns),
    [searchColumns]
  );
  const getRowId = useCallback((row: LogListRow) => row.id, []);

  // Match membership is data-level, computed against the listing source
  // under the same universe + filter + sort as the rows — so matches keep
  // covering rows outside the loaded page once the listing paginates.
  const fileMatches = useLogsListingMatches({
    filter,
    orderBy,
    getValue,
    getComparator,
    getFilterType,
    accessorsKey,
    listing,
    term: findTerm,
    enabled: showFind,
    getRowId,
    rowText,
    searchKey,
  });
  const { reset: resetMatches } = fileMatches;

  // Folders and pending tasks have no listing record; match them locally
  // over the (small) overlay slice of the display rows.
  const overlayIndex = useMemo(
    () =>
      showFind
        ? buildSearchIndex(
            rows.filter((row) => row.type !== "file"),
            searchColumns,
            (row) => row.id
          )
        : undefined,
    [showFind, rows, searchColumns]
  );

  // Display-order match list: membership from the queries, order from the
  // rendered rows. (Under pagination the ordering piece moves to the
  // snapshot key list; membership stays as-is.)
  const matchIds = useMemo(() => {
    if (!findTerm) return [];
    const matchSet = new Set([
      ...(fileMatches.ids ?? []),
      ...(overlayIndex ? findMatches(overlayIndex, findTerm) : []),
    ]);
    return rows.filter((row) => matchSet.has(row.id)).map((row) => row.id);
  }, [findTerm, fileMatches.ids, overlayIndex, rows]);

  const handleFindTermChange = useCallback(() => {
    setFindTerm(findInputRef.current?.value ?? "");
    // New term: jump back to the first match.
    setCurrentMatchIndex(0);
  }, []);

  const goToMatch = useCallback(
    (index: number) => {
      if (matchIds.length === 0) return;
      setCurrentMatchIndex(
        ((index % matchIds.length) + matchIds.length) % matchIds.length
      );
    },
    [matchIds.length]
  );

  // Clamp: a data flush can shrink the match list under a stale index.
  const activeMatchIndex = Math.min(
    currentMatchIndex,
    Math.max(matchIds.length - 1, 0)
  );
  const activeMatchId =
    matchIds.length > 0 ? matchIds[activeMatchIndex] : undefined;

  // Any change to the open band's active match re-arms it after a row click.
  const [armedFor, setArmedFor] = useState({ showFind, activeMatchId });
  if (
    armedFor.showFind !== showFind ||
    armedFor.activeMatchId !== activeMatchId
  ) {
    setArmedFor({ showFind, activeMatchId });
    setMatchDisarmed(false);
  }
  // Closing the band or unmounting persists this as the selection, so closing
  // doesn't snap back to the prior row (matches the AG grid). Display prefers
  // `activeMatchId` while the band is open, so the persisted value only
  // matters from then on.
  const armedMatchId = showFind && !matchDisarmed ? activeMatchId : undefined;

  const closeFind = useCallback(() => {
    if (armedMatchId !== undefined) persistSelectedId(armedMatchId);
    setShowFind(false);
    setFindTerm("");
    resetMatches();
    setCurrentMatchIndex(0);
  }, [armedMatchId, persistSelectedId, resetMatches]);

  useUnmount(() => {
    if (armedMatchId !== undefined) persistSelectedId(armedMatchId);
  });

  const handleFindInputKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        closeFind();
      } else if (e.key === "Enter") {
        e.preventDefault();
        goToMatch(activeMatchIndex + (e.shiftKey ? -1 : 1));
      }
    },
    [goToMatch, activeMatchIndex, closeFind]
  );

  const openFind = useCallback(() => {
    setShowFind(true);
    setTimeout(() => findInputRef.current?.focus(), 100);
  }, []);
  useFindBandShortcut(openFind, {
    onClose: closeFind,
    isOpen: showFind,
  });

  return (
    <div className={clsx(gridStyles.gridWrapper)}>
      {showFind && (
        <FindBandUI
          inputRef={findInputRef}
          value={findTerm}
          onChange={handleFindTermChange}
          onKeyDown={handleFindInputKeyDown}
          onClose={closeFind}
          onPrevious={() => goToMatch(activeMatchIndex - 1)}
          onNext={() => goToMatch(activeMatchIndex + 1)}
          disableNav={matchIds.length === 0}
          noResults={
            // Only claim "no results" once membership for the *displayed*
            // term has settled — debounce flushed and a real result (not a
            // stale placeholder, not an error) landed for it.
            !!findTerm && matchIds.length === 0 && fileMatches.settled
          }
          matchCount={findTerm ? matchIds.length : undefined}
          matchIndex={findTerm ? activeMatchIndex : undefined}
        />
      )}
      <div className={clsx(gridStyles.gridContainer)}>
        <DataGrid<LogListRow>
          data={rows}
          columns={columns}
          columnVisibility={visibility}
          sorting={sorting}
          onSortingChange={handleSortingChange}
          columnFilters={columnFilters}
          onColumnFilterChange={handleColumnFilterChange}
          columnSizing={columnSizing}
          onColumnSizingChange={handleColumnSizingChange}
          columnOrder={columnOrder}
          onColumnOrderChange={handleColumnOrderChange}
          getRowId={(row) => row.id}
          selectedRowId={activeMatchId ?? persistedSelectedId}
          onSelectedRowChange={handleSelectedRowChange}
          onRowActivate={handleRowActivate}
          getRowHref={(row) => toFullUrlMaybe(row.url)}
          autoFocus
          ariaLabel="Evaluation logs"
          loading={totalRowCount === 0 && busy}
        />
      </div>
    </div>
  );
};
