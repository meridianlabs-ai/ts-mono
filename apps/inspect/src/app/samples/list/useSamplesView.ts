import { useCallback, useMemo } from "react";

import { type TaskSamplesView } from "@tsmono/inspect-common/types";
import type { PickerColumn } from "@tsmono/inspect-components/dataGrid";

import { useSelectedLogDetails } from "../../../state/hooks";
import { useStore } from "../../../state/store";
import { useCurrentLogFile } from "../../routing/currentSelection";
import { type WireScoreColorScale } from "../../shared/samples-grid/colorScale";
import { SCORE_FIELD_RAW_PREFIX } from "../../shared/samples-grid/columns";

import { type SamplesViewState } from "./samplesView";
import {
  liftEvalView,
  pickActiveView,
  resolveSamplesView,
  withUnlistedColumns,
} from "./samplesView.converters";

/** Single subscription to the eval-author-supplied `task_samples_view`
 *  descriptor (after picking an active variant from a multi-view list).
 *  Backs every hook that reads from the wire side. */
function useEvalDefaultSamplesView(): TaskSamplesView | undefined {
  const evalDefaultField =
    useSelectedLogDetails()?.eval.viewer?.task_samples_view ?? null;
  return useMemo(() => pickActiveView(evalDefaultField), [evalDefaultField]);
}

/** Single subscription + resolution; backs every hook that needs a
 *  field off the resolved view. Reads the per-log bucket keyed by the
 *  currently-selected log file so customizations don't bleed across logs
 *  with different scorers / eval config. */
function useResolvedSamplesView(): SamplesViewState {
  const logFile = useCurrentLogFile();
  const stored = useStore((state) =>
    logFile ? state.logs.samplesListState.byLog[logFile] : undefined
  );
  const evalDefault = useEvalDefaultSamplesView();
  return useMemo(
    () => resolveSamplesView(stored, evalDefault),
    [stored, evalDefault]
  );
}

/** Just the resolved `multiline` — for callers that need it before
 *  computing `allColumns` (which the full hook requires). */
export function useSamplesViewMultiline(): boolean {
  return useResolvedSamplesView().multiline;
}

// Stable fallbacks: a fresh `{}` per render would invalidate every
// downstream memo (columnDefs, scoreColorScales) and re-fire the
// `redrawRows` effect in SamplesTab on every render — tearing down and
// recreating all grid row DOM each time.
const kNoScoreLabels: Record<string, string> = Object.freeze({});
const kNoScoreColorScales: Record<string, WireScoreColorScale> = Object.freeze(
  {}
);

/** Eval-author-supplied score-label overrides. Read straight from
 *  the wire (no persistence) so a user's stored view from a prior
 *  eval can't shadow the current eval's labels. Returns an empty
 *  object when no overrides are present. */
export function useSamplesViewScoreLabels(): Record<string, string> {
  return useEvalDefaultSamplesView()?.score_labels ?? kNoScoreLabels;
}

/** Eval-author-supplied score-cell colour scales. Same wire-only
 *  access pattern as `useSamplesViewScoreLabels` — never lifted into
 *  the persisted runtime state, so colour scales from a prior eval
 *  can't bleed into the current one. */
export function useSamplesViewScoreColorScales(): Record<
  string,
  WireScoreColorScale
> {
  const evalDefault = useEvalDefaultSamplesView();
  return evalDefault?.score_color_scales ?? kNoScoreColorScales;
}

/** Resolved `colorScalesEnabled` — same access pattern as the
 *  multiline companion above. Read in `SamplesTab` so the columns
 *  builder can decide whether to attach a `cellStyle` callback. */
export function useSamplesViewColorScalesEnabled(): boolean {
  return useResolvedSamplesView().colorScalesEnabled;
}

/** Resolved `compactScores` — same access pattern as the multiline
 *  companion above. Read in `SamplesTab` before columns are built so
 *  the flag can flow into `buildSampleColumns`. */
export function useSamplesViewCompactScores(): boolean {
  return useResolvedSamplesView().compactScores;
}

export interface UseSamplesViewResult {
  view: SamplesViewState;
  columnVisibility: Record<string, boolean>;
  setView: (next: SamplesViewState) => void;
  patchView: (partial: Partial<SamplesViewState>) => void;
  setColumnVisibility: (visibility: Record<string, boolean>) => void;
  setMultiline: (multiline: boolean) => void;
  setCompactScores: (compactScores: boolean) => void;
  setColorScalesEnabled: (enabled: boolean) => void;
  /** Reset just the column list (order + visibility) to the
   *  eval-author default (when present) or the caller's default
   *  visibility. Sort, filter, multiline, and compactScores are left
   *  alone. */
  resetColumns: () => void;
}

/**
 * Window onto the SampleList scope's `TaskSamplesView` descriptor. Resolves
 * stored > eval-author default > built-in default, then lists any column the
 * view doesn't with its default visibility. Only the setters write to the
 * store, so a log the user only looks at leaves nothing behind.
 *
 * Selected-scores projection (the `score__*` ↔ `selectedScores` split)
 * stays in `SamplesTab` for now.
 */
export function useSamplesView(
  allColumns?: PickerColumn[],
  options?: {
    defaultVisibility?: (col: PickerColumn) => boolean;
  }
): UseSamplesViewResult {
  const { defaultVisibility } = options ?? {};

  const evalDefault = useEvalDefaultSamplesView();
  const resolved = useResolvedSamplesView();
  // Merged from the columns alone, so the compiler keeps the merged list
  // across width and sort changes, and the grid doesn't re-sort its rows.
  const columns =
    allColumns && defaultVisibility
      ? withUnlistedColumns(resolved.columns, allColumns, defaultVisibility)
      : resolved.columns;
  const view = { ...resolved, columns };
  const logFile = useCurrentLogFile();
  const setSampleListViewAction = useStore(
    (state) => state.logsActions.setSampleListView
  );

  const setSampleListView = useCallback(
    (next: SamplesViewState) => {
      if (!logFile) return;
      setSampleListViewAction(logFile, next);
    },
    [logFile, setSampleListViewAction]
  );

  const columnVisibility = useMemo<Record<string, boolean>>(() => {
    const v: Record<string, boolean> = {};
    for (const col of view.columns) v[col.id] = col.visible;
    return v;
  }, [view.columns]);

  // Starts from the view without the unlisted columns, so a sort or resize
  // leaves them following their defaults. Column writers pass the full list.
  const patchView = useCallback(
    (partial: Partial<SamplesViewState>) => {
      setSampleListView({ ...resolved, ...partial });
    },
    [resolved, setSampleListView]
  );

  const setColumnVisibility = useCallback(
    (visibility: Record<string, boolean>) => {
      const seen = new Set<string>();
      const nextColumns: SamplesViewState["columns"] = [];
      for (const c of view.columns) {
        const nextVisible = visibility[c.id];
        nextColumns.push(
          nextVisible !== undefined ? { id: c.id, visible: nextVisible } : c
        );
        seen.add(c.id);
      }
      for (const [id, visible] of Object.entries(visibility)) {
        if (!seen.has(id)) nextColumns.push({ id, visible });
      }
      patchView({ columns: nextColumns });
    },
    [view.columns, patchView]
  );

  // Toggle setters write the value into `userOverrides` so future renders
  // know the user has explicitly flipped this field. Without that flag,
  // `resolveSamplesView` lets eval-author defaults shadow the stored value.
  const setMultiline = useCallback(
    (multiline: boolean) =>
      patchView({
        multiline,
        userOverrides: { ...view.userOverrides, multiline },
      }),
    [patchView, view.userOverrides]
  );

  // Score columns are sized per mode (narrow and rotated vs. wide), so a
  // width set in one mode would be wrong in the other: the toggle drops
  // score-column widths and keeps every other column's.
  const setCompactScores = useCallback(
    (compactScores: boolean) =>
      patchView({
        compactScores,
        userOverrides: { ...view.userOverrides, compactScores },
        columnWidths:
          view.columnWidths &&
          Object.fromEntries(
            Object.entries(view.columnWidths).filter(
              ([id]) => !id.startsWith(SCORE_FIELD_RAW_PREFIX)
            )
          ),
      }),
    [patchView, view.userOverrides, view.columnWidths]
  );

  const setColorScalesEnabled = useCallback(
    (colorScalesEnabled: boolean) =>
      patchView({
        colorScalesEnabled,
        userOverrides: { ...view.userOverrides, colorScalesEnabled },
      }),
    [patchView, view.userOverrides]
  );

  const setView = useCallback(
    (next: SamplesViewState) => setSampleListView(next),
    [setSampleListView]
  );

  const resetColumns = useCallback(() => {
    if (!allColumns) return;
    // Columns the eval-author default doesn't list fall through to the
    // same default visibility unlisted columns get on read.
    const evalCols = liftEvalView(evalDefault).columns;
    const evalMap = new Map(evalCols.map((c) => [c.id, c.visible]));
    const nextColumns: SamplesViewState["columns"] = allColumns.map((col) => {
      const id = col.id;
      const evalVisible = evalMap.get(id);
      if (evalVisible !== undefined) return { id, visible: evalVisible };
      return {
        id,
        visible: defaultVisibility ? defaultVisibility(col) : true,
      };
    });
    patchView({ columns: nextColumns });
  }, [allColumns, evalDefault, defaultVisibility, patchView]);

  return {
    view,
    columnVisibility,
    setView,
    patchView,
    setColumnVisibility,
    setMultiline,
    setCompactScores,
    setColorScalesEnabled,
    resetColumns,
  };
}
