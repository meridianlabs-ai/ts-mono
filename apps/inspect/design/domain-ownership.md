# Viewer domain concerns & ownership

The ownership map for the inspect viewer's startup/data layer.

The map has three kinds of entries, and they are not interchangeable:

- **Subsystems** — owned concerns with a private interior and a narrow public
  surface. Interior concerns have exactly one consumer: their subsystem. Rules
  about them are structural (nothing outside can reach them), not policed.
- **Media** — shared infrastructure that subsystems write into and consumers
  read from (the react-query cache). A medium has writers and readers, so it
  can't be swallowed into either side.
- **Derivations** — values computed from other state, never imperatively set,
  with no owner (loading/error status).

The headline rule: **the log-data acquisition subsystem is the only code that
talks to the backend about log data** — listing, previews, details, sample
data, and the pending-samples buffer alike. Everything else either produces
prioritized work into it or consumes results from the media it feeds.

The companion contract: **a data hook is called, returns data, and the data
stays current**. How it is kept fresh — polling, streaming, invalidation,
cache seeding, making a dir's engine — is the implementing layer's private
concern. Above log_data exactly two imperative verbs survive: _invalidate_
(event handlers requesting freshness — `refreshLog`, `invalidateLogListing`) and
_initialize_ (composition roots). Everything else is declarative
subscription; no consumer kicks off lower-layer work from a lifecycle
effect, and no third party mounts a hook to keep data warm for others.

## Subsystems

### App configuration

The one currency for "how is this app configured": `api` instance,
`singleFileMode`, `loader`, `logFile`, versions, `logDir`/`absLogDir`. Single
cache entry `["app-config"]`. `api` and `logDir` are one snapshot: an api
instance is bound to one dir at construction (the `ClientAPI` contract), so a
dir change rebuilds the config — new instance, new dir, published together —
rather than mutating either in place.

**Surface** — `app_config/hooks.ts` (`useAppConfig`, `useAppConfigAsync`, and
`getApi`, an asserting non-React accessor for the api), `app_config/AppConfigGate.tsx`, `app_config/LogLocationGate.tsx` (mounted above the
config gate: refuses a link-named location on another origin, which the
viewer's CSP would block anyway, #615), `resolveRouteLogFile` (route names are
untrusted input; browser-direct backends keep them inside the resolved dir),
`useLogDir` / `useAbsLogDir` in `app_config/hooks.ts` (logDir accessors over the config cache entry; the
one post-resolution mutation is embedded VS Code live-nav via `setLogRoot`),
and the sanctioned non-React escape hatches on
`app_config/appConfig.ts` (`getAppConfig` asserting, `peekAppConfig` non-asserting).
Priority order for reading config: `useAppConfig` → `useAppConfigAsync` →
`resolveAppConfig` → `getAppConfig` / `getApi` / `peekAppConfig`.

**Interior** (sole consumer: config resolution):

| Concern               | What it is                                                                                                                                                                                                                                                                                                                         | Module                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Invocation log source | The log source named at invocation time (`?log_dir=`, `?log_file=`, `#logview-state`, none). Pure input; parsed exactly once by `resolveBootstrap()`, never consulted after config resolution.                                                                                                                                     | `app_config/urlLogSource.ts`               |
| Backend selection     | Choosing the view-server / static-http / vscode backend from the invocation. Pure function, invoked once during bootstrap; yields a `BackendBootstrap` — dir discovery (`resolveLogRoot` / `resolveConfiguredDir`) plus per-dir construction (`createApi(logDir)`) — because no api can exist before the dir is known.             | `app_config/resolveBackend.ts`             |
| Single-file detection | Whether the invocation names a single log file. Exposed downstream only as the `singleFileMode` flag on resolved config.                                                                                                                                                                                                           | `app_config/singleFileMode.ts`             |
| Log location trust    | Who may _set_ the log location (embedded config, the VS Code host) versus merely _propose_ one (`?log_dir=` / `?log_file=`, hash routes). A proposal on another origin that the browser would fetch directly is surfaced on the bootstrap for `LogLocationGate`, which refuses it; same-origin proposals are the page's own scope. | `app_config/logLocationTrust.ts`           |
| Bootstrap config      | The sync-knowable prefix of the config: `backend`, `singleFileMode`, `loader`, `logFile`. Exists so the pre-gate boot path has something honest to read — its only consumer outside resolution is the composition root (`main.tsx`), which is exempt (see below).                                                                  | `app_config/appConfig.ts` (`getBootstrap`) |

### Log-data acquisition

Owns **all** backend log-data reads, at every granularity — collection-level
(dir listing / discovery), item-level (Log content at previewed/detailed
depth), and sample-level
(completed EvalSamples, event streaming, the pending-samples buffer) — **and all
the freshness mechanism behind them**: poll cadence, enablement mechanics,
etag threading, the per-dir engine. Mode-independent: alive in dir mode and
single-file mode alike (the discovery interior is dormant in single-file
mode). Output flows through the `logsContent` sink into the database. Lists
and open logs read the database, and its change signals
(`log_data/databaseListings.ts`) refetch them after each commit.

**Surface** — param-driven data hooks, keyed on explicit
`(logDir, logFile, …)` arguments and selection-ignorant:

- `useLogsSync(logDir, scope)` (`log_data/useLogsSync.ts`) — sync the listing
  for a mounted panel and report its `ListingStatus` (`loading` — a sync
  round-trip in flight, for prominent chrome like the navbar activity bar;
  `busy` — additionally folding in engine background fetching, for
  subordinate indications; `error` — no sync of the log dir has
  succeeded this session, a blocking failure; `refreshError` — a sync failed
  after one succeeded, so the listing stays up and the navbar flags it);
  subscribing also keeps the listing fresh (a shared client-events poll
  re-syncs on host `refresh-evals` events and periodically).
  `imperativeLogData.invalidateLogListing()` is the invalidation counterpart for
  external freshness events.
- `readLogsListing` / `readLogsOverview` / `readLogsProgress`
  (`log_data/logsListingRead.ts`) — the listing reads, database scans the
  list pages run as queryFns: one `LogListingRow` (the Log entity row +
  retried marking) per file, the page's aggregates and column facts, and the
  per-log run state the samples page counts and filters by. Refetched after
  each commit that changed a log row.
- `useSamplesListing({logDir, scope, …})` (`log_data/samplesListing.ts`) —
  sample summaries under a scope (one file, or a path prefix), each row
  carrying its log's display context. Db-backed queryFns, refetched after
  each commit that wrote sample summaries, paged-shape params from day one.
- `useSampleSummaries(logDir, logFile)` (`log_data/sampleSummaries.ts`) — the
  live sample-summary list for a log. That the list is assembled from two
  sources (the settled summaries store + the pending buffer) with dedup
  and streaming-path normalization is subsystem-private.
- `useRunningMetrics(logDir, logFile)` (`log_data/pendingSamples.ts`) — a
  running eval's live metrics. That they travel in the pending-samples
  buffer is subsystem-private.
- `useEvalSampleData(logDir, handle)` (`log_data/sampleData.ts`) — a sample's
  EvalSample, stream, and status as one derivation. Which path serves the EvalSample
  (completed fetch, error-summary fallback, live stream, finalize handoff)
  is subsystem-private.
- `usePassiveEvalSampleData(logDir, handle)` (`log_data/sampleData.ts`) — the
  EvalSampleData for a handle iff its EvalSample is resident, read passively
  (never fetches); else undefined. Absence is a normal answer: the EvalSample
  is resident only while the sample is (recently) loaded. For surfaces that
  must stay fetch-free (e.g. the invalidation banner in the title bar);
  anything that _wants_ the sample uses `useEvalSampleData`.
- `useLog(logDir, logFile)` (`log_data/log.ts`) — one log at detailed depth:
  its header as `LogDataState<LogHeader>` (`{data, loading, error}`): a
  per-entity db-backed cache entry holding the log's stored row and sample
  summaries from one read (evictable; reread after each commit that wrote a
  log row) whose mount demands detailed depth from the engine (read-through:
  a cached log settles instantly with a background refresh). `error` is a
  _retrieval_ failure: this session's fetch of the details failed and there
  is no cached header to show. Eval errors are data inside `data`.
  Refreshing is `imperativeLogData.invalidateLogDetail`, never an imperative
  fetch.
- `useDatabaseStats`.

plus **`imperativeLogData`** (`log_data/imperativeLogData.ts`) — the single
object holding every non-hook entry point consumed outside the subsystem.
Membership test: a verb belongs there iff a human or external event issues
it; a verb another layer needs to run a mechanism is a mis-homed mechanism.
The verbs: `invalidateLogDetail(logDir, logFile)` (user refresh / edit-save),
`invalidateLogListing()` (external listing-freshness events), and `clearData()`
(user-initiated local-data reset). There is no _initialize_ verb: the first
hook or verb to ask makes the engine for the resolved config's dir
(`engineFor`), and after a dir change the next ask stops that engine and makes
another. Growing the `ImperativeLogData` interface is a design decision,
not a convenience. (`syncLogs` and `fetchLog` stay in-subsystem as the
queryFn behind `useLogsSync` and the mount-demand behind `useLog`.)
Consumers don't know a replicator or an engine exists; they subscribe to
data and it stays current.

**Interior** (sole consumers: each other):

| Concern            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Module                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Engine session     | `engineFor(logDir)` — the fetch engine for the resolved config snapshot, made at the first ask with that snapshot's api, the session's database and the dir's sink. One engine serves one dir for its whole life: after a config change (a VS Code dir switch replaces api and dir together) the next ask stops the old dir's engine and makes a new one, and nothing stops an engine when the viewer unmounts. A stopped engine hands the sink nothing more: a listing sync or a fetch it had in flight is dropped, since dirs can nest and so share rows. A write it handed over before the stop still lands. A caller holding a dir the config has left gets no engine and no error: its query is keyed under that dir, and an error there would be what a return to the dir shows first. Also owns sync concurrency (a per-session trailing-coalesce serializes overlapping listing syncs; scheduling itself is react-query's). | `log_data/engineSession.ts`                                                               |
| Poll mechanics     | Enablement derivations (`shouldPollPendingSamples`, `shouldStreamRunningSample`), cadence (server refresh hint / fixed intervals), etag threading, tick counters, the client-events tick. Polling lifetime = subscriber lifetime; no imperative start/stop.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `log_data/pendingSamples.ts`, `log_data/runningSampleQuery.ts`, `log_data/useLogsSync.ts` |
| Fetch engine       | The item-level fetch mechanism: priority `WorkQueue`s, in-flight dedupe (per-item completion promises), read-through cache over the local database, batched sink writes. Framework-free and dependency-injected at construction (`api`, `database`, sink) — unit-testable with fakes (`log_data/fetchEngine.test.ts`); never imports react-query or zustand. Producer-ignorant: it doesn't know who enqueues.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `log_data/fetchEngine.ts` (one instance per log dir)                                      |
| Local log database | Persistence of Log entity rows + sample summaries (IndexedDB, one database per origin, a dir is a path prefix). Every write goes through the sink. The shared handle is opened by the first reader or engine to ask (`sessionDatabase`), and a failed open is tried again by the next ask. A single-file session's database lives in memory (`OpenDatabase.openInMemory`): the sink writes to it and the listings read it, and its engine reads nothing from it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | instance in `log_data/databaseInstance.ts`                                                |
| Discovery          | `syncListing(api, engine)` — list the dir, diff against the engine's known listing (new / changed / deleted), produce the result into the engine (`applyListing`). Calls `api.get_logs` — the collection-level half of the subsystem's backend access. A stateless function: no queues, no lifecycle, no state of its own (serialization is the engine session's; scheduling is react-query's). UI-ignorant; dormant in single-file mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `log_data/listingSync.ts`                                                                 |
| Engine status      | `syncing` (queue activity), `dbStats`, and each log's fetch state (attempts and errors, kept for the session only and never persisted) — high-frequency ephemeral service status in an engine-owned external store, consumed via `useSyncExternalStore`. The hooks subscribe through the engine session and read whichever engine is current, so none holds an engine across a dir change. Neither zustand nor react-query. `syncing` feeds `useLogsSync`'s busy signal; `dbStats` surfaces as `useDatabaseStats`; a failed details fetch surfaces as `useLogHeader`'s error.                                                                                                                                                                                                                                                                                                                                                       | `fetchEngine` store, read by `log_data/useFetchEngineStatus.ts`                           |
| Sample queries     | The completed-EvalSample query (`useSample`, with the error-summary fallback) and the streaming query (`useRunningSample`) — composed with the passive cache read (`usePassiveEvalSample`) by `useEvalSampleData`'s path-selection derivation (`deriveSampleData`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `log_data/sampleQuery.ts`, `log_data/runningSampleQuery.ts`, `log_data/sampleData.ts`     |
| Sample fetch       | Completed EvalSamples: `fetchSample` wraps `api.get_log_sample` plus `resolveSample` normalization (attachment/pool-ref expansion, legacy-shape migration). Framework-free, api-injected, unit-tested with fakes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `log_data/sampleFetch.ts`                                                                 |
| Sample streaming   | Per-sample streaming session over `api.get_log_sample_data`: cursors, message/call pools, event mapping, attachment + pool-ref resolution. `tick()` keeps the events-array identity stable across no-op ticks; `shouldFinalizeStreamingSample` / `hasSampleDataUpdates` are the finalize decisions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `log_data/sampleStream.ts`                                                                |

### Selected-log lifecycle

Everything that follows from "the user is viewing this log" — thin
_selection bindings_: read the current identity from the route-derived
`CurrentSelectionProvider`, delegate to a
param-driven log_data hook. No polling mechanics, no API calls, no cache
writes; a binding that grows a queryFn has sunk too low.

- **Details binding** — `useSelectedLogDetail()` delegates to
  `useLog(logDir, selectedLogFile)`; `useSelectedLogLoading()`
  derives from it. Refresh = `imperativeLogData.invalidateLogDetail` (the
  `refreshLog` action) — there is no imperative refresh path.
  (`state/selectedLogDetails.ts`)
- **Running-metrics binding** — `useSelectedRunningMetrics()` delegates to
  `useRunningMetrics(logDir, selectedLogFile)`. (`state/hooks.ts`)
- **Sample-summaries binding** — `useSelectedSampleSummaries()` delegates to
  `useSampleSummaries(logDir, selectedLogFile)`. (`state/hooks.ts`)
- **Sample-data binding** — `useSelectedEvalSampleData()` delegates to
  `useEvalSampleData(logDir, currentSampleHandle)`; likewise
  `useSelectedSampleInvalidation()`. (`state/hooks.ts`)
- **Score selection** — the user's score-column choice is stored with the
  log file it was made on and read back only for that file, so a new log
  starts from its defaults with no reset step. (`selectedScoresFor` in
  `state/logSlice.ts`)
- **Sample reaction controller** — resets per-sample UI state that isn't
  derivable from the new sample (scroll/list positions, collapsed events,
  timeline selection), keyed on sample identity. No fetching.
  (`SampleLoadController`)

The sorting rule: **freshness mechanism is acquisition interior; only
selection-awareness stays outside.** The deeper rule is unchanged —
acquisition never reads selection — because the log_data hooks take explicit
params and this layer binds them.

### UI state (leaf)

Filters, highlighted rows, and grid state belong in zustand. The sample tab
lives only in the URL.
The current log/sample belongs to the router; `CurrentSelectionProvider`
resolves the route through the configuration trust boundary and derives the
single-sample inline case from summaries. Its context contains no writable
selection. Data consumers bind to that context rather than a store mirror.

`highlightedSample` remembers list selection across detail navigation; it is
never an active data source. `loadedLog` is no longer stored. The public embed
hooks subscribe to the actual router outside RouterProvider and derive loaded
status from the data cache. See [route ownership](../../../design/route-state-ownership.md)
for VS Code restoration and compatibility.

The store remains known only by components/handlers; nothing writes into it
from acquisition (engine status flows through its own external store).

## Media & derivations

- **React-query cache** — the server-data medium: handles, previews, details,
  EvalSamples, running-sample streams, pending samples, flow, eval-set,
  versions; never in zustand. What acquisition stores comes back through
  database-backed queries (the list scans, the samples listings, the per-log
  entry), so the _medium_ belongs to neither side. `log_data/logsContent.ts`
  is the sink implementation, the only caller of the database's mutators;
  consumers read the hooks off the barrel.
- **Loading / error status** — derivations of `AsyncData`, never imperatively
  set. Log-open path: the selected-log query (`LogViewLayout` error panel +
  activity, `ApplicationNavbar` via `useSelectedLogLoading`). Listing path: the
  panels' sync query (`useLogsSync`) and engine `syncing`.

## Composition roots

`main.tsx` (the pre-gate bootstrap read — backend transport capabilities, no
api instance — and `initializeStore(capabilities, storage)`), plus
`createEngine` in `log_data/engineSession.ts`: the engine's mode-aware
wiring from the resolved config snapshot. **Roots are exempt from the
containment rules** — they construct interiors, so they may see constructors
and pre-resolution state. Nothing else is exempt.

## Awareness hierarchy

Arrows point at what a layer is allowed to know.

```
Components / handlers ──→ hooks only (useAppConfig/useLogDir/useEvalSet/
       │                  useCurrentLogFile/useDatabaseStats/useStore)
       │                  zustand (UI-state leaf) lives here; knows nothing below
       ▼
Lifecycle controllers     AppConfigGate, SampleLoadController,
       │                  ThemePreferenceSyncController (reactions / irreducible
       │                  effects; no fetching)
       ▼
Server-data medium        react-query cache ←─ acquisition sink; queries:
       │                  log list scans, per-entity log, samples listings,
       │                  sample, running-sample, pending samples,
       │                  logs-sync, client-events, flow, eval-set
       ▼
Log-data acquisition      surface: data hooks (useLogsSync /
       │                  useLog / useSamplesListing / useSampleSummaries /
       │                  useRunningMetrics /
       │                  useEvalSampleData / usePassiveEvalSampleData /
       │                  useDatabaseStats) ·
       │                  imperativeLogData (invalidateLogDetail /
       │                  invalidateLogListing / clearData)
       │                  interior: engine session · fetchEngine · database · discovery
       │                  · poll mechanics · sample queries · status store ·
       │                  sampleFetch · sampleStream
       ▼
App configuration         surface: useAppConfig / useLogDir / getAppConfig
                          interior: urlLogSource · resolveBackend · singleFileMode ·
                          bootstrap (consumed once at resolution)
```

### Rules

- Lower layers never import upward; interiors never import outside their
  subsystem.
- Each subsystem is a directory (`app_config/`, `log_data/`) whose `index.ts`
  barrel exports exactly the public surface. External modules import only the
  barrel; everything else in the dir is subsystem-private (in-dir tests import
  modules directly). No test-only barrel exports — a test that needs a
  module's internals lives in the module's directory.
- React reaches down only through hooks or a subsystem surface (from
  controllers / event handlers).
- **Only acquisition talks to the backend about log data** — `api.get_logs`,
  `api.get_log_summaries_settled`, `api.get_log_details`, `api.get_log_sample`,
  `api.get_log_sample_data`, `api.get_log_pending_samples`, and
  `api.client_events` are called from its interior and nowhere else — no
  exceptions. Producers enqueue; consumers await `fetch()` promises or read
  queries. Priority is an argument, not an architecture.
- Containment is earned, not assumed. An interior placement requires: (a) the
  subsystem is the sole consumer, (b) the concern is conceptually subordinate —
  a mechanism of the subsystem's policy, and (c) for acquisition, the concern
  is UI-ignorant. Sole-consumership alone is not sufficient.
- App config has exactly one currency and one cache entry (`["app-config"]`);
  the invocation input is consumed once at resolution and never consulted
  after.
- **Nothing writes into zustand from below.**
- **Loading/error are derivations of `AsyncData`**, never imperatively set.
- **Hook return shapes**: a hook that can load/fail returns `AsyncData` (or a
  status object like `ListingStatus`); a passive projection returns the bare
  value (or `undefined`). A hook that requires a caller to pass in data the
  subsystem itself owns is an interior read in disguise.
- Acquisition's interior stays UI-ignorant: the engine and discovery never read
  selection. "The selected log is responsive" is the details query fetching at
  `user` priority, which front-runs queued background work in the same queue.
- Freshness is engine policy: a cached completed log is served immediately and
  refreshed in the background; a cached _running_ log is never served stale.
  On-demand refresh is query invalidation, which re-runs the same `fetch()`.

## Boundaries (outside acquisition, by design)

- **Listing reads** — the log-list UI runs acquisition's database scans
  (`log_data/logsListingRead.ts`) as queryFns, which filter and sort there.
  Serving the listing from a server-side query is a possible future step;
  those scans are the only coupling that would move.
- **Active selection** — derived from the router at the UI boundary; acquisition
  receives explicit log/sample parameters and never reads routing or zustand.
