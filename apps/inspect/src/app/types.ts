import { SortingState } from "@tanstack/react-table";

import {
  ApprovalEvent,
  AttachmentData,
  BranchEvent,
  CommunicationEvent,
  CompactionEvent,
  ContentDocument,
  ContentImage,
  ContentText,
  ErrorEvent,
  EventData,
  InfoEvent,
  InputEvent,
  LoggerEvent,
  ModelEvent,
  ReviewEvent,
  SampleInitEvent,
  SampleLimitEvent,
  SandboxEvent,
  ScoreEvent,
  SentinelEvent,
  StateEvent,
  StepEvent,
  StoreEvent,
  SubtaskEvent,
  SwarmEvent,
  ToolEvent,
} from "@tsmono/inspect-common/types";
import type { ColumnFilter } from "@tsmono/inspect-components/columnFilter";
import type { VirtualListStateSnapshot } from "@tsmono/react/virtual";

import { SampleSummary } from "../client/api/types";

import type { SamplesViewState } from "./samples/list/samplesView";

export interface AppState {
  showFind: boolean;
  tabs: {
    // Only a tab the user clicked; see useSampleTab. Older builds also saved
    // automatic defaults under `sample`, which nothing reads now.
    clickedSample?: string;
  };
  dialogs: {
    transcriptFilter: boolean;
    options: boolean;
  };
  scrollPositions: Record<string, number>;
  listPositions: Record<string, VirtualListStateSnapshot>;
  visibleRanges: Record<
    string,
    { startIndex: number; endIndex: number; totalCount: number }
  >;
  collapsed: Record<string, boolean>;
  messages: Record<string, boolean>;
  propertyBags: Record<string, Record<string, unknown>>;
  displayMode?: "rendered" | "raw";
  logsSampleView: boolean;
}

export interface DisplayedSample {
  logFile: string;
  sampleId: string | number;
  epoch: number;
}

export interface LogsState {
  listing: LogsListing;
  samplesListState: {
    // samplesPanel is cross-log by nature (lists samples from many logs in
    // a directory); it keeps the single-bucket shape. The single-log view
    // (logViewSamples) is keyed per log file so user customizations in one
    // log don't bleed into another with different scorers / eval config.
    byScope: {
      samplesPanel: {
        columnVisibility: Record<string, boolean>;
      } & SamplesPanelGridState;
    };
    /** Per-log TaskSamplesView descriptors keyed by log file path. Missing
     *  entries fall through to the eval-author default and then the
     *  built-in default — see `useSamplesView`. */
    byLog: Record<string, SamplesViewState>;
    displayedSamples?: Array<DisplayedSample>;
    previousSamplesPath?: string;
  };
}

/** Persisted cross-log samples-panel grid state (TanStack). All fields are
 *  optional so a fresh (or pre-refactor rehydrated) scope entry means "no
 *  customization yet" and the panel's defaults apply. */
export interface SamplesPanelGridState {
  sorting?: SortingState;
  /** Active per-column filters, keyed by column id. */
  columnFilters?: Record<string, ColumnFilter>;
  /** User-resized column widths, keyed by column id. */
  columnSizing?: Record<string, number>;
}

/** Per-scope log-list grid state (TanStack). */
export interface LogListGridState {
  sorting: SortingState;
  /** Active per-column filters, keyed by column id. */
  columnFilters?: Record<string, ColumnFilter>;
  /** User-resized column widths, keyed by column id. */
  columnSizing?: Record<string, number>;
  /** User-reordered column ids (drag-to-reorder). Columns missing from the
   *  list render after it in definition order. */
  columnOrder?: string[];
  /** Id of the last-selected row. Persisted so the highlight (and the
   *  arrow-key anchor) survives navigating into a log and back. */
  selectedRowId?: string;
}

export interface LogsListing {
  selectedRowIndex?: number | null;
  // Grid state stored independently per scope (Tasks vs Folders, each folder,
  // etc.). Switching between scopes loads that scope's own state; switching
  // back restores it. Keyed by `${mode}::${currentDir}`.
  gridStateByScope: Record<string, LogListGridState>;
  columnVisibility: Record<string, boolean>;
}

export interface SampleHandle {
  id: string | number;
  epoch: number;
  logFile: string;
}

export interface LogState {
  highlightedSample?: SampleHandle;

  filter: string;
  filterError?: FilterError;

  selectedScores?: ScoreLabel[];
  scores?: ScoreLabel[];

  filteredSampleCount?: number;
}

export type SampleStatus = "ok" | "loading" | "streaming" | "error";

export interface EventFilter {
  /** Excluded event types; null means the (dynamic) default exclusions. */
  filteredTypes: string[] | null;
}

/** Evidence selection, owned by one sample tab (`key`): reading it under any
 *  other sample or tab yields no mode and no selection, so switching either
 *  resets the Select latch without an effect. */
export interface EvidenceSelectionState {
  key: string | null;
  active: boolean;
  selectedIds: string[];
  lastToggledId: string | null;
}

export interface SampleState {
  visiblePopover?: string;
  /** A sample's shared terminals view is mounted: the log and sample headers
   *  collapse to give it the height. */
  terminalsViewOpen: boolean;

  collapsedEvents: Record<string, Record<string, boolean>> | null;
  collapsedIdBuckets: Record<string, Record<string, boolean>>;
  collapsedMode: "collapsed" | "expanded" | null;
  eventFilter: EventFilter;

  selectedOutlineId?: string;

  evidenceSelection: EvidenceSelectionState;

  // Timeline swimlane state
  timelineSelected: string | null;
  activeTimelineIndex: number;
}

export type Event =
  | SampleInitEvent
  | SampleLimitEvent
  | BranchEvent
  | CompactionEvent
  | SandboxEvent
  | StateEvent
  | StoreEvent
  | ModelEvent
  | ToolEvent
  | ApprovalEvent
  | ReviewEvent
  | SentinelEvent
  | CommunicationEvent
  | SwarmEvent
  | InputEvent
  | ScoreEvent
  | ErrorEvent
  | LoggerEvent
  | InfoEvent
  | StepEvent
  | SubtaskEvent;

export interface Logs {
  log_dir: string;
  files: string[];
}

export interface ScoreLabel {
  name: string;
  scorer: string;
}

export interface SampleFilter {
  value?: string;
  error?: FilterError;
}

export interface FilterError {
  from: number;
  to: number;
  message: string;
  severity: "warning" | "error";
}

export type SampleMode = "none" | "single" | "many";

export interface ContentTool {
  type: "tool";
  content: (ContentImage | ContentText | ContentDocument)[];
}

export interface RunningSampleData {
  events: Map<string, EventData>;
  attachments: Map<string, AttachmentData>;
  summary?: SampleSummary;
}
