import { LogHandle } from "@tsmono/inspect-common";
import { throttle } from "@tsmono/util";

import {
  ClientAPI,
  Log,
  LogDepth,
  LogDetails,
  LogPreview,
} from "../client/api/types";
import { OpenDatabase } from "../client/database";
import { toLogPreview } from "../client/utils/type-utils";
import { WorkPriority, WorkQueue, WorkResult } from "../utils/workQueue";

/**
 * The one place backend log-list data (details, previews) is fetched.
 *
 * Owns the priority work queues and per-item completion promises, and reads
 * the local database to decide what to fetch; every write goes through the
 * sink. Producers (replication discovery, polling) enqueue work; consumers
 * await `fetch()` promises or read the database the sink writes. Priority is
 * an argument, not an architecture.
 *
 * Framework-free by design: `api`, `database`, and the sink are injected
 * at the composition root; the engine never imports react-query or zustand.
 * Mode-independent: alive in dir mode (with the replication producer) and
 * single-file mode (no producer) alike.
 *
 * One instance serves one log dir for its whole life. After a dir change the
 * next ask for an engine stops the instance and makes another, so nothing
 * an instance still has in flight can reach a different dir's state.
 */

/**
 * Urgency of a fetch: `user` = someone is looking at it, front-runs
 * everything; `elevated` = freshness matters soon (a running log's poll
 * tick, newly changed files); `background` = backfill.
 */
export type FetchPriority = "background" | "elevated" | "user";

const toWorkPriority = (priority: FetchPriority): WorkPriority => {
  switch (priority) {
    case "user":
      return WorkPriority.User;
    case "elevated":
      return WorkPriority.High;
    case "background":
      return WorkPriority.Medium;
  }
};

// The kind of a queued fetch — the single queue's batch group. Batches never
// mix kinds, so a worker call only ever sees one.
type LogWorkKind = "preview" | "details";

interface LogWork {
  kind: LogWorkKind;
  handle: LogHandle;
}

const workId = (kind: LogWorkKind, name: string) => `${kind}:${name}`;

// Each work item gets its own handle object: claims are stamped by handle
// identity, and callers pass the same row object to more than one enqueue.
const previewWork = (handle: LogHandle): LogWork => ({
  kind: "preview",
  handle: { ...handle },
});
const detailsWork = (handle: LogHandle): LogWork => ({
  kind: "details",
  handle: { ...handle },
});

// The queue's TOutput. Tagging a successful value with its own kind lets
// onComplete narrow it (via a plain `=== "preview"` check) without a type
// assertion — the queue itself is kind-agnostic.
type LogWorkValue =
  | { kind: "preview"; value: LogPreview }
  | { kind: "details"; value: LogDetails };

/**
 * The write surface the engine writes results through — the `logsContent`
 * seam bound to a log dir (and its database) at the composition root.
 * `writeDetails` takes transport payloads — the sink normalizes them into
 * the entity stores; the engine never learns about the split, only which
 * payloads could not be ingested.
 */
export interface LogsContentSink {
  /** Applies a listing sync (deletes, resets and the listing) as one
   *  commit, and resolves to the dir's rows. */
  applyListing(change: ListingChange): Promise<Log[]>;
  writePreviews(previews: Record<string, LogPreview>): Promise<void>;
  writeDetails(
    details: Record<string, LogDetails>
  ): Promise<Record<string, Error>>;
  clearAll(): Promise<void>;
}

/** The database reads the engine performs; writes go through the sink. */
export type EngineDatabase = Pick<
  OpenDatabase,
  "readLogs" | "readLogRow" | "getCacheStats"
>;

export interface FetchEngineDeps {
  api: ClientAPI;
  /** What an earlier visit stored, which the engine reads through to before
   *  it fetches. Null when there is nothing from an earlier visit (a
   *  single-file session, whose database is in memory): every read misses. */
  database: EngineDatabase | null;
  sink: LogsContentSink;
  /** The log dir this session replicates — the query scope for database
   *  reads (the database itself is unified across dirs). */
  logDir: string;
}

export interface DbStats {
  logCount: number;
  previewCount: number;
  detailsCount: number;
}

export interface FetchEngineStatus {
  syncing: boolean;
  dbStats: DbStats;
  /** When a listing sync last landed in this session (epoch ms). A listing
   *  read from the database doesn't count: it may be arbitrarily old.
   *  Cleared when data is cleared. */
  lastSyncedAt: number | undefined;
}

/** What a listing sync found. `listing` is the server's listing (a delta or
 *  the full list); `invalidated` names files whose cached content is stale
 *  (new/changed); `deleted` names files that no longer exist. */
export interface ListingChange {
  listing: LogHandle[];
  invalidated: string[];
  deleted: string[];
  /** The listing names every file in the dir, not only what is new. */
  complete?: boolean;
}

/**
 * A replication discovery result. `persistListing` applies the change to the
 * database in one commit and re-reads the full list; otherwise the engine
 * takes the listing as given, and the sink is not told of its `deleted` or
 * `invalidated` (the one caller passes none). Static listings skip the
 * commit when unchanged and persist when manifest membership changes.
 */
export interface ListingUpdate extends ListingChange {
  persistListing: boolean;
}

/** Queue/batching tunables — production defaults; tests shrink them. */
export interface FetchEngineOptions {
  /** Single global concurrency cap shared by previews and details (≈ a
   *  browser per-host connection pool). */
  concurrency?: number;
  previewBatchSize?: number;
  flushDelayMs?: number;
  statsDelayMs?: number;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const kInitialStats: DbStats = {
  logCount: 0,
  previewCount: 0,
  detailsCount: 0,
};

/** The status of an engine that has done nothing yet. */
export const kIdleEngineStatus: FetchEngineStatus = {
  syncing: false,
  dbStats: kInitialStats,
  lastSyncedAt: undefined,
};

// How many preview tasks to fetch at High priority before the long tail drops
// to Medium — keeps the first screenful fresh without starving detail work.
const kPreviewFirstWave = 25;

// A file whose fetch has settled-failed this many times is presumed
// permanently broken (not transient) — backfill gives up on it until an
// invalidation (a changed file) or a new session clears its fetch state.
const kMaxFetchAttempts = 5;

/**
 * What the engine knows about fetching one log this session: a domain
 * separate from eval status/error (those are in the log's content). Attempts
 * gate backfill retries; the details error is what an open log reports.
 */
export interface LogFetchState {
  preview_fetch_error?: string;
  preview_attempts: number;
  details_fetch_error?: string;
  details_attempts: number;
}

const emptyFetchState = (): LogFetchState => ({
  preview_attempts: 0,
  details_attempts: 0,
});

const withFailure = (
  row: LogFetchState | undefined,
  kind: LogWorkKind,
  error: Error
): LogFetchState => {
  const base = row ?? emptyFetchState();
  return kind === "preview"
    ? {
        ...base,
        preview_fetch_error: error.message,
        preview_attempts: base.preview_attempts + 1,
      }
    : {
        ...base,
        details_fetch_error: error.message,
        details_attempts: base.details_attempts + 1,
      };
};

// Returns `row` itself when the outcome changes nothing.
const afterOutcome = (
  row: LogFetchState | undefined,
  kind: LogWorkKind,
  result: WorkResult<LogWorkValue>
): LogFetchState | undefined => {
  if (!result.ok) {
    return withFailure(row, kind, result.error);
  }
  if (!row) {
    return row;
  }
  const hadPreviewError =
    row.preview_fetch_error !== undefined || row.preview_attempts > 0;
  const hadDetailsError =
    row.details_fetch_error !== undefined || row.details_attempts > 0;
  if (kind === "preview") {
    return hadPreviewError
      ? { ...row, preview_fetch_error: undefined, preview_attempts: 0 }
      : row;
  }
  // A details success also lands a derived preview (see onDetailsComplete),
  // so it clears a stale preview failure too.
  return hadPreviewError || hadDetailsError
    ? {
        preview_fetch_error: undefined,
        preview_attempts: 0,
        details_fetch_error: undefined,
        details_attempts: 0,
      }
    : row;
};

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

export class FetchEngine {
  private readonly _deps: FetchEngineDeps;
  private _stopped = false;

  // The current listing: the stored rows, then what each sync returned. The
  // engine's own copy, so diffing a poll needs no database read.
  private _handles: LogHandle[] | undefined = undefined;
  private _storedRows: Promise<LogHandle[]> | undefined;

  private readonly _queue: WorkQueue<LogWork, LogWorkValue>;
  private _processingCount = 0;

  // Completion promises for `fetch()` callers, keyed by resolved log name.
  // An entry exists from enqueue until resolve/reject, so concurrent callers
  // share one fetch (in-flight dedupe). Settle-only (void): no caller reads
  // the payload, and the cache-hit path couldn't produce one without
  // re-reading every summary row.
  private readonly _pendingFetches = new Map<string, Deferred<void>>();
  // Names currently claimed by a worker (no longer in the queue) — a
  // duplicate `fetch()` must not re-enqueue these.
  private readonly _inFlightDetails = new Set<string>();
  // Names whose next fetch must bypass any server-side cache (cached=false).
  private readonly _freshDetails = new Set<string>();
  // Names with an ACTIVE (non-passive) fetch() outstanding — a passive call
  // (ensure-presence, e.g. a sample-adjacent mount) never adds itself here,
  // so a cache hit doesn't refresh on its behalf. A later active call
  // joining the same in-flight fetch adds the key too, upgrading it.
  private readonly _activeSettles = new Set<string>();
  private _claimSeq = 0;
  // Each claimed details read's seq, keyed by handle INSTANCE (each work
  // item has its own) — a name-keyed map here let overlapping same-name
  // claims collide, spuriously dropping whichever settled second.
  private readonly _detailsClaims = new WeakMap<LogHandle, number>();
  // The most recently CLAIMED details read per name — ingest ordering: a
  // superseded read's commit is dropped so its stale snapshot can't land
  // after (or instead of) the newer read's data.
  private readonly _latestDetailsClaim = new Map<string, number>();

  // Fetch outcomes per log name, for this engine only: a new session
  // retries every file that failed in the last one.
  private _fetchStates: Record<string, LogFetchState> = {};

  // Batched sink writes for background completions (user-awaited completions
  // write immediately).
  private _pendingPreviewWrites: Record<string, LogPreview> = {};
  private _pendingDetailWrites: Record<string, LogDetails> = {};
  // The details claim each staged payload came from (see recordIngestFailures).
  private _pendingDetailClaims: Record<string, number> = {};
  private _flushingPreviews = false;
  private _flushingDetails = false;
  private readonly _throttledFlushPreviewWrites: () => void;
  private readonly _throttledFlushDetailWrites: () => void;
  private readonly _throttledUpdateDbStats: () => void;

  private _status = kIdleEngineStatus;
  private readonly _statusListeners = new Set<() => void>();

  constructor(deps: FetchEngineDeps, options: FetchEngineOptions = {}) {
    this._deps = deps;
    // Read now, ahead of any fetch. A log opened before the first sync stores
    // a row, and a sync that took it for an earlier visit's would delete it
    // when the server's listing does not name it.
    this._storedRows = this.readStoredRows();
    this._throttledUpdateDbStats = throttle(() => {
      this.updateDbStats();
    }, options.statsDelayMs ?? 1000);
    this._throttledFlushPreviewWrites = throttle(() => {
      this.flushPreviewWrites();
    }, options.flushDelayMs ?? 250);
    this._throttledFlushDetailWrites = throttle(() => {
      this.flushDetailWrites();
    }, options.flushDelayMs ?? 250);

    // Single queue: previews and details share one concurrency cap (a
    // browser has one connection pool, not one per kind), but never batch
    // together (`batchGroup`) — a 24-file preview batch and a singleton
    // detail fetch have nothing in common.
    this._queue = new WorkQueue<LogWork, LogWorkValue>({
      name: "Log-Fetch-Queue",
      concurrency: options.concurrency ?? 6,
      batchGroup: (work) => work.kind,
      batchSizeFor: (work) =>
        work.kind === "preview" ? (options.previewBatchSize ?? 24) : 1,
      processingDelay: 10,
      onProcessingChanged: this.processingChanged,
      getId: (work) => workId(work.kind, work.handle.name),
      worker: (items) => {
        const head = items[0];
        if (!head) {
          return Promise.resolve([]);
        }
        return head.kind === "preview"
          ? this.previewWorker(items.map((item) => item.handle))
          : this.detailsWorker(items.map((item) => item.handle));
      },
      onComplete: (results, inputs) => {
        const head = inputs[0];
        if (head?.kind === "preview") {
          this.onPreviewComplete(results, inputs);
        } else if (head?.kind === "details") {
          this.onDetailsComplete(results, inputs);
        }
      },
    });
    // The options popover shows these counts whether or not a sync lands.
    // Not through the throttle: its first call is the first sync's.
    this.updateDbStats();
  }

  /** Give every details read in a just-claimed batch a fresh claim seq —
   *  called as the first statement of the worker, i.e. synchronously, before
   *  any await, so it reflects claim time. Ingest checks the per-name latest
   *  seq to drop superseded reads' commits. */
  private markDetailsClaims(handles: LogHandle[]): void {
    handles.forEach((log) => {
      const seq = ++this._claimSeq;
      this._detailsClaims.set(log, seq);
      this._latestDetailsClaim.set(log.name, seq);
    });
  }

  private async previewWorker(
    handles: LogHandle[]
  ): Promise<WorkResult<LogWorkValue>[]> {
    const results = await this._deps.api.get_log_summaries_settled(
      handles.map((log) => log.name)
    );
    return results.map((result) =>
      result.ok
        ? { ok: true, value: { kind: "preview", value: result.value } }
        : result
    );
  }

  private onPreviewComplete(
    results: WorkResult<LogWorkValue>[],
    inputs: LogWork[]
  ): void {
    inputs.forEach((work, i) => {
      const result = results[i];
      if (!result) {
        return;
      }
      if (!result.ok) {
        console.error(
          `Preview fetch failed for ${work.handle.name}:`,
          result.error
        );
        return;
      }
      if (result.value.kind !== "preview") {
        return;
      }
      this._pendingPreviewWrites[work.handle.name] = result.value.value;
    });
    this._throttledFlushPreviewWrites();
    this.recordFetchOutcomes("preview", results, inputs);
  }

  /**
   * Record fetch outcomes: a settled failure upserts the kind's
   * error/attempts, and a settled success clears them.
   */
  private recordFetchOutcomes(
    kind: LogWorkKind,
    results: WorkResult<LogWorkValue>[],
    inputs: LogWork[]
  ): void {
    let changed = false;
    for (const [i, work] of inputs.entries()) {
      const result = results[i];
      if (!result) {
        continue;
      }
      const name = work.handle.name;
      const row = this._fetchStates[name];
      const next = afterOutcome(row, kind, result);
      if (next !== undefined && next !== row) {
        this._fetchStates[name] = next;
        changed = true;
      }
    }
    if (changed) {
      this.notifyStatus();
    }
  }

  /**
   * Record details that fetched but could not be ingested as failed details
   * fetches. Ingestion is a pure function of the fetched bytes, so a retry
   * would fail identically: the file goes straight to the attempt cap, which
   * leaves it for an invalidation (a changed file) or a new session to retry.
   * Ingestion resolves after the settle, so a failure is dropped when a
   * newer read of the log has been claimed since the payload's own
   * (`claims`) — the newer read owns the outcome.
   */
  private recordIngestFailures(
    failures: Record<string, Error>,
    claims: Record<string, number | undefined>
  ): void {
    const current = Object.entries(failures).filter(
      ([name]) =>
        claims[name] !== undefined &&
        claims[name] === this._latestDetailsClaim.get(name)
    );
    if (current.length === 0) {
      return;
    }
    for (const [name, failure] of current) {
      this._fetchStates[name] = {
        ...withFailure(this._fetchStates[name], "details", failure),
        details_attempts: kMaxFetchAttempts,
      };
    }
    this.notifyStatus();
  }

  private async detailsWorker(
    handles: LogHandle[]
  ): Promise<WorkResult<LogWorkValue>[]> {
    this.markDetailsClaims(handles);
    handles.forEach((log) => this._inFlightDetails.add(log.name));
    try {
      return await Promise.all(
        handles.map(async (log): Promise<WorkResult<LogWorkValue>> => {
          const fresh = this._freshDetails.delete(log.name);
          try {
            const details = await this._deps.api.get_log_details(
              log.name,
              fresh ? false : undefined
            );
            return { ok: true, value: { kind: "details", value: details } };
          } catch (error) {
            if (fresh) {
              // Re-arm for the retry. Consume-at-read + re-add-on-failure
              // (never clear on settle) because the flag is keyed by name:
              // a mid-flight invalidation can set it for a NEWER re-enqueued
              // fetch while this attempt is in flight, and a settle-time
              // delete would consume that newer intent, letting the re-fetch
              // serve the memoized stale snapshot. A final failure
              // deliberately leaves the flag set — the next fetch of this
              // log over-fetches fresh once, erring safe.
              this._freshDetails.add(log.name);
            }
            return { ok: false, error: toError(error) };
          }
        })
      );
    } finally {
      // Scoped to the worker call (not to "settled"), so a retried item is
      // correctly no longer "in flight" once it's back in the queue.
      handles.forEach((log) => this._inFlightDetails.delete(log.name));
    }
  }

  private onDetailsComplete(
    results: WorkResult<LogWorkValue>[],
    inputs: LogWork[]
  ): void {
    this.recordFetchOutcomes("details", results, inputs);
    inputs.forEach((work, i) => {
      const name = work.handle.name;
      const result = results[i];
      if (!result) {
        return;
      }
      const waiter = this._pendingFetches.get(name);
      if (!result.ok) {
        if (waiter) {
          this._pendingFetches.delete(name);
          this._activeSettles.delete(name);
          waiter.reject(result.error);
        }
        return;
      }
      if (result.value.kind !== "details") {
        return;
      }
      // A newer read of this log was claimed after this one — its result
      // supersedes this one regardless of settle order, so committing here
      // would let a stale snapshot land last. Skip entirely (data, derived
      // preview, waiter): the newer read's own settle handles all three.
      const claim = this._detailsClaims.get(work.handle);
      const latest = this._latestDetailsClaim.get(name);
      if (latest !== undefined && claim !== latest) {
        return;
      }
      const claims = { [name]: claim };
      const detail = result.value.value;
      let preview: LogPreview;
      try {
        preview = toLogPreview(detail);
      } catch (caught) {
        const error = toError(caught);
        this.recordIngestFailures({ [name]: error }, claims);
        if (waiter) {
          this._pendingFetches.delete(name);
          this._activeSettles.delete(name);
          waiter.reject(error);
        }
        return;
      }
      // Cross-kind coalesce: these details already repaint the preview via
      // toLogPreview below, so a queued preview fetch for the same log is
      // now redundant. Persist the derived preview (not just cache it) on
      // EVERY ok settle — waitered or background — so a coalesced-away
      // preview fetch still lands a real, db-backed preview row instead of
      // leaving the file to thrash findMissingPreviews.
      this._queue.removeByIds([workId("preview", name)]);
      this._pendingPreviewWrites[name] = preview;
      this._throttledFlushPreviewWrites();
      if (waiter) {
        this._pendingFetches.delete(name);
        // Someone is waiting on this, so land it now rather than in the
        // next batched flush. The waiter resolves ahead of ingestion; a
        // payload that then fails to ingest surfaces as a details fetch
        // error, not a rejection.
        void this._deps.sink
          .writeDetails({ [name]: detail })
          .then((failures) => this.recordIngestFailures(failures, claims))
          .catch(() => {});
        this._activeSettles.delete(name);
        waiter.resolve();
      } else {
        this._pendingDetailWrites[name] = detail;
        if (claim !== undefined) {
          this._pendingDetailClaims[name] = claim;
        }
        this._throttledFlushDetailWrites();
      }
    });
  }

  /** Drop queued work and reject pending waiters. Final: the engine takes
   *  no work afterwards, and what it has in flight settles into nothing. */
  public stop(): void {
    this._stopped = true;
    this._queue.clear();
    this._pendingPreviewWrites = {};
    this._pendingDetailWrites = {};
    this._pendingDetailClaims = {};
    const error = new Error("Fetch engine stopped");
    for (const waiter of this._pendingFetches.values()) {
      waiter.reject(error);
    }
    this._pendingFetches.clear();
  }

  private readStoredRows(): Promise<LogHandle[]> {
    const { database, logDir } = this._deps;
    // Empty unless an earlier read failed. A row this engine fetched since
    // is its own, and must not pass for one an earlier visit left.
    const fetched = new Set(this._latestDetailsClaim.keys());
    const reading: Promise<LogHandle[]> = database
      ? database
          .readLogs({ prefix: logDir })
          .then((rows) => (rows ?? []).filter((row) => !fetched.has(row.name)))
      : Promise.resolve([]);
    // The next ask reads again.
    reading.catch(() => {
      this._storedRows = undefined;
    });
    return reading;
  }

  private requireRunning(): void {
    if (this._stopped) {
      throw new Error("Fetch engine stopped");
    }
  }

  /** Whether a listing sync has landed in this session (a listing read from
   *  the database doesn't count). */
  public synced(): boolean {
    return this._status.lastSyncedAt !== undefined;
  }

  /** The current listing: the stored rows until a sync returns one, so the
   *  first sync diffs against what an earlier visit left. */
  public async listing(): Promise<LogHandle[]> {
    this.requireRunning();
    if (this._handles === undefined) {
      const rows = await (this._storedRows ??= this.readStoredRows());
      this.requireRunning();
      this._handles ??= rows;
      // The rows carry every header, and a sync's listing replaces them.
      this._storedRows = undefined;
    }
    return this._handles;
  }

  /**
   * Ensure a log's content reaches `depth` — the one demand entry point.
   * The depth is a hint the engine translates to endpoint choice, batching,
   * and priority; consumers never name payloads.
   *
   * `previewed`: an enqueue-or-bump of the cheap projection, fire-and-forget
   * (the promise resolves at enqueue; hooks read the result off the database).
   * `listed` resolves immediately — listing discovery owns that tier.
   *
   * `detailed`: read-through — a cached row for a completed log resolves
   * immediately and a fresh read is scheduled in the
   * background; a cached *running* log is only provisional, so the promise
   * waits for the fresh read. `opts.fresh` skips the immediate cache
   * resolution outright (the caller knows the cached row is stale, e.g.
   * after editing the log). Concurrent calls for the same log share one
   * fetch.
   *
   * `opts.demand` (default `"active"`) marks WHO is asking: `"passive"` is
   * ensure-presence — on a cache hit it never re-enqueues a background
   * refresh. An active call sharing an in-flight passive fetch upgrades it.
   */
  public ensure(
    key: string,
    opts: {
      depth: LogDepth;
      priority: FetchPriority;
      fresh?: boolean;
      demand?: "active" | "passive";
    }
  ): Promise<void> {
    if (this._stopped) {
      return Promise.reject(new Error("Fetch engine stopped"));
    }
    if (opts.depth === "listed") {
      return Promise.resolve();
    }
    if (opts.depth === "previewed") {
      this._queue.enqueue(
        [previewWork({ name: key })],
        toWorkPriority(opts.priority)
      );
      return Promise.resolve();
    }
    if (opts.demand !== "passive") {
      this._activeSettles.add(key);
    }
    const pending = this._pendingFetches.get(key);
    if (pending) {
      if (opts.fresh) {
        // The in-flight attempt already consumed its own fresh flag at read
        // time; re-arm it so the NEXT fetch (not this joined one) honors it
        // — erring fresh rather than silently dropping the request.
        this._freshDetails.add(key);
      }
      if (!this._inFlightDetails.has(key)) {
        this._queue.enqueue(
          [detailsWork({ name: key })],
          toWorkPriority(opts.priority)
        );
      }
      return pending.promise;
    }
    const waiter = deferred<void>();
    this._pendingFetches.set(key, waiter);
    this.beginFetch(key, opts.priority, waiter, opts.fresh ?? false).catch(
      (caught: unknown) => {
        if (this._pendingFetches.get(key) === waiter) {
          this._pendingFetches.delete(key);
          this._activeSettles.delete(key);
        }
        waiter.reject(toError(caught));
      }
    );
    return waiter.promise;
  }

  private async beginFetch(
    key: string,
    priority: FetchPriority,
    waiter: Deferred<void>,
    fresh: boolean
  ): Promise<void> {
    const { database } = this._deps;
    const cached = !fresh && database ? await database.readLogRow(key) : null;
    // Not ours any more: a listing change or `stop()` settled it meanwhile.
    if (this._pendingFetches.get(key) !== waiter) {
      return;
    }
    if (cached?.header !== undefined && cached.status !== "started") {
      this._pendingFetches.delete(key);
      // Consult `_activeSettles` live (not a `passive` flag captured at call
      // start) so an active fetch that joined this same pending fetch while
      // the db read above was in flight still counts as active demand.
      const active = this._activeSettles.delete(key);
      waiter.resolve();
      if (!active) {
        // Ensure-presence only: the data exists, so resolve — but nobody
        // actively wants this log open, so no background refresh (an active
        // fetch later triggers one).
        return;
      }
      // The row may be stale (e.g. edited server-side since it was cached);
      // refresh in the background at the caller's priority.
    }
    this._freshDetails.add(key);
    this._queue.enqueue([detailsWork({ name: key })], toWorkPriority(priority));
  }

  /**
   * Apply a replication discovery result: clear deleted/invalidated files
   * (and abandon their work, queued or in flight), activate the listing,
   * then backfill — invalidated details a caller is waiting on at User
   * priority and the rest at High, missing/interrupted previews in a
   * High first wave with a Medium tail, missing details at Medium behind the
   * tail. Returns the full activated listing.
   */
  public async applyListing(update: ListingUpdate): Promise<LogHandle[]> {
    // Dirs can nest, so a sync that outlived its engine could reset rows the
    // next dir's engine has since filled.
    this.requireRunning();
    const stale = [...update.deleted, ...update.invalidated];
    if (stale.length > 0) {
      // Work under way for these files may hold what they were before the
      // change, so it is abandoned, in flight or not: nothing it fetched is
      // written. The same goes for what earlier work staged for writing.
      this._queue.abandonByIds(
        stale.flatMap((name) => [
          workId("preview", name),
          workId("details", name),
        ])
      );
      // Before the sink drops any cached content: an error from the old
      // file must not outlive the header that was hiding it.
      // No claim from before the change owns the file's fetch state now: a
      // failure still settling for the old content must not come back.
      stale.forEach((name) => {
        delete this._pendingDetailWrites[name];
        delete this._pendingPreviewWrites[name];
        delete this._fetchStates[name];
        this._latestDetailsClaim.delete(name);
      });
      // Nothing answers for a deleted file now: its waiter is rejected here,
      // and fetch state tells a view of it why there is no header.
      for (const name of update.deleted) {
        const error = new Error(`Log file deleted: ${name}`);
        this._fetchStates[name] = withFailure(undefined, "details", error);
        const waiter = this._pendingFetches.get(name);
        if (waiter) {
          this._pendingFetches.delete(name);
          this._activeSettles.delete(name);
          waiter.reject(error);
        }
      }
      this.notifyStatus();
    }

    let full: Log[] | LogHandle[];
    let rows: Log[] | undefined;
    if (update.persistListing) {
      try {
        rows = await this._deps.sink.applyListing({
          deleted: update.deleted,
          invalidated: update.invalidated,
          listing: update.listing,
          complete: update.complete,
        });
      } catch (error) {
        this.readAgainForWaiters(update.invalidated);
        throw error;
      }
      full = rows;
    } else {
      full = update.listing;
    }
    this.requireRunning();
    this._handles = full;
    this.setStatus({ lastSyncedAt: Date.now() });

    const invalidatedSet = new Set(update.invalidated);
    const invalidated = full.filter((handle) =>
      invalidatedSet.has(handle.name)
    );

    // A caller's read goes in before anything else can claim a free worker.
    this.readAgainForWaiters(update.invalidated);

    // Previews enqueue first — `claimNextBatch` breaks priority ties by
    // insertion order, so the Medium preview tail sorts ahead of the Medium
    // details backfill and a cold listing paints every preview before the
    // per-file detail fetches start.
    this.queuePreviewBackfill(full, rows, invalidated);
    this.queueDetailBackfill(full, rows, invalidated);
    this._throttledUpdateDbStats();
    return full;
  }

  // A caller waiting on a file in a listing change lost the work it was
  // waiting on: read the file again, fresh, ahead of the backfill.
  private readAgainForWaiters(names: string[]): void {
    const waiting = names.filter((name) => this._pendingFetches.has(name));
    waiting.forEach((name) => this._freshDetails.add(name));
    this._queue.enqueue(
      waiting.map((name) => detailsWork({ name })),
      WorkPriority.User
    );
  }

  /** Clear all cached log data (database + cache). */
  public clearData(): void {
    void this._deps.sink.clearAll().catch(() => {});
    this._handles = [];
    this._storedRows = undefined;
    this._fetchStates = {};
    this.setStatus({ lastSyncedAt: undefined });
    this._throttledUpdateDbStats();
  }

  // --- status (external store; consumed via useFetchEngineStatus) ---

  public subscribeStatus = (listener: () => void): (() => void) => {
    this._statusListeners.add(listener);
    return () => {
      this._statusListeners.delete(listener);
    };
  };

  public getStatus = (): FetchEngineStatus => this._status;

  /** This session's fetch outcomes for a log, by its listed name. Read it
   *  under `subscribeStatus`: every change notifies those listeners. */
  public fetchState = (name: string): LogFetchState | undefined =>
    this._fetchStates[name];

  private setStatus(patch: Partial<FetchEngineStatus>): void {
    this._status = { ...this._status, ...patch };
    this.notifyStatus();
  }

  private notifyStatus(): void {
    this._statusListeners.forEach((listener) => listener());
  }

  // --- internals ---

  private processingChanged = (processing: boolean) => {
    this._processingCount += processing ? 1 : -1;
    const syncing = this._processingCount > 0;
    if (syncing !== this._status.syncing) {
      this.setStatus({ syncing });
    }
  };

  private attemptsFor(name: string, kind: LogWorkKind): number {
    const row = this._fetchStates[name];
    if (!row) {
      return 0;
    }
    return kind === "preview" ? row.preview_attempts : row.details_attempts;
  }

  /**
   * Partition backfill candidates by prior fetch-state attempts: a file that
   * has settled-failed `kMaxFetchAttempts` times is skipped outright (it's
   * presumed broken, not transient); one with fewer prior failures is
   * demoted to Low priority so it can't crowd out never-tried files: `normal`
   * keeps the caller's already-decided priority.
   */
  private gateBackfill(
    handles: LogHandle[],
    kind: LogWorkKind
  ): { normal: LogHandle[]; retry: LogHandle[] } {
    const normal: LogHandle[] = [];
    const retry: LogHandle[] = [];
    for (const handle of handles) {
      const attempts = this.attemptsFor(handle.name, kind);
      if (attempts >= kMaxFetchAttempts) {
        continue;
      }
      (attempts > 0 ? retry : normal).push(handle);
    }
    return { normal, retry };
  }

  /**
   * Which listed files still need their content backfilled at each tier —
   * depth is read straight off the rows (no per-store probes). `rows` is
   * what the sync's commit read back; a listing taken as given has none, so
   * everything counts as missing.
   */
  private missingAtDepth(
    full: LogHandle[],
    rows: Log[] | undefined,
    kind: LogWorkKind
  ): LogHandle[] {
    if (rows === undefined) {
      return full;
    }
    const byName = new Map(rows.map((row) => [row.name, row]));
    return full.filter((handle) => {
      const row = byName.get(handle.name);
      if (!row) {
        return true;
      }
      if (kind === "details") {
        // A detailed row with "started" status is a mid-run snapshot — the
        // run may have finished since, so it doesn't count as cached.
        return row.depth !== "detailed" || row.status === "started";
      }
      // A previewed "started" row is likewise a snapshot to re-fetch.
      return row.depth === "listed" || row.status === "started";
    });
  }

  private queueDetailBackfill(
    full: LogHandle[],
    rows: Log[] | undefined,
    invalidated: LogHandle[]
  ): void {
    const seen = new Set(invalidated.map((handle) => handle.name));
    const missing = this.missingAtDepth(full, rows, "details").filter(
      (handle) => !seen.has(handle.name)
    );
    if (invalidated.length > 0) {
      // An invalidated file changed on the server; a cache-tolerant read
      // (the client-api's memoized remote file) would re-serve the stale
      // snapshot it was invalidated to replace.
      invalidated.forEach((handle) => this._freshDetails.add(handle.name));
      // Not the files `readAgainForWaiters` already enqueued: a free worker
      // claims work as it is enqueued, so a second enqueue is a second read.
      this._queue.enqueue(
        invalidated
          .filter((handle) => !this._pendingFetches.has(handle.name))
          .map(detailsWork),
        WorkPriority.High
      );
    }
    const { normal, retry } = this.gateBackfill(missing, "details");
    if (normal.length > 0) {
      // Medium, below the previews' High first wave and — because previews
      // enqueue first and ties break by insertion order — behind the Medium
      // preview tail too: on a cold dir every cheap batched preview paints
      // before the heavyweight per-file details backfill starts. Details
      // only outrank previews on explicit demand (User `ensure`) or
      // invalidation (above).
      this._queue.enqueue(normal.map(detailsWork), WorkPriority.Medium);
    }
    if (retry.length > 0) {
      this._queue.enqueue(retry.map(detailsWork), WorkPriority.Low);
    }
  }

  private queuePreviewBackfill(
    full: LogHandle[],
    rows: Log[] | undefined,
    invalidated: LogHandle[]
  ): void {
    const tasks = [...invalidated];
    const seen = new Set(tasks.map((task) => task.name));

    const missing = this.missingAtDepth(full, rows, "preview").filter(
      (handle) => !seen.has(handle.name)
    );
    const { normal, retry } = this.gateBackfill(missing, "preview");
    normal.forEach((handle) => {
      seen.add(handle.name);
      tasks.push(handle);
    });
    retry.forEach((handle) => seen.add(handle.name));

    if (tasks.length > 0) {
      this._queue.enqueue(
        tasks.slice(0, kPreviewFirstWave).map(previewWork),
        WorkPriority.High
      );
      this._queue.enqueue(
        tasks.slice(kPreviewFirstWave).map(previewWork),
        WorkPriority.Medium
      );
    }
    if (retry.length > 0) {
      this._queue.enqueue(retry.map(previewWork), WorkPriority.Low);
    }
  }

  private flushPreviewWrites(): void {
    if (this._flushingPreviews) {
      return;
    }
    const updates = this._pendingPreviewWrites;
    this._pendingPreviewWrites = {};
    if (Object.keys(updates).length === 0) {
      return;
    }
    this._flushingPreviews = true;
    this._deps.sink
      .writePreviews(updates)
      .catch(() => {})
      .finally(() => {
        this._throttledUpdateDbStats();
        this._flushingPreviews = false;
        // Trailing coalesce — see flushDetailWrites.
        if (Object.keys(this._pendingPreviewWrites).length > 0) {
          this.flushPreviewWrites();
        }
      });
  }

  private flushDetailWrites(): void {
    if (this._flushingDetails) {
      return;
    }
    const updates = this._pendingDetailWrites;
    const claims = this._pendingDetailClaims;
    this._pendingDetailWrites = {};
    this._pendingDetailClaims = {};
    if (Object.keys(updates).length === 0) {
      return;
    }
    this._flushingDetails = true;
    this._deps.sink
      .writeDetails(updates)
      .then((failures) => this.recordIngestFailures(failures, claims))
      .catch(() => {})
      .finally(() => {
        this._throttledUpdateDbStats();
        this._flushingDetails = false;
        // Trailing coalesce: a settle that staged writes while this flush was
        // in flight had its own flush attempt swallowed by the guard above —
        // without a re-run those writes sit staged indefinitely.
        if (Object.keys(this._pendingDetailWrites).length > 0) {
          this.flushDetailWrites();
        }
      });
  }

  private updateDbStats(): void {
    const { database, logDir } = this._deps;
    // The throttle can fire after `stop()`, and a read would open the database.
    if (!database || this._stopped) {
      return;
    }
    database
      .getCacheStats({ prefix: logDir })
      .then((stats) =>
        this.setStatus({
          dbStats: {
            logCount: stats.logFiles,
            previewCount: stats.logSummaries,
            detailsCount: stats.logHeaders,
          },
        })
      )
      // Stats are advisory; ignore read failures.
      .catch(() => {});
  }
}
