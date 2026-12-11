# DB-backed listing queries (filter / sort / count / paginate in Dexie)

> **Status.** The logs listing is now db-first: `readLogsListing`
> (`log_data/logsListingRead.ts`) is the row source — the queryFn scans the
> scope, marks retried runs, shapes records per view (`fileLogItem` owns
> row-universe membership), and runs the plan; the grid no longer queries a
> memory-resident row list, and the synchronous in-memory fallback is gone.
> Where rows come from is an explicit scope-level dispatch
> (`isCacheOnlyListingScope`: the row list, or else the database), the
> `last_synced` gate is removed (reads serve warm/partial data; a change listener streams updates
> in, see "Refetching during replication" below), and pending tasks merge
> into the page as a sorted overlay
> (`mergeSortedRows`).
>
> The page around the grid is also pagination-fenced. All full-list
> derivations sit behind read-layer projections that share
> `scanListingRows` (each becomes a snapshot projection under keys-first,
> so pagination changes only this module):
>
> - `readLogsOverview` — folders, pending anti-join `taskIds`,
>   progress/footer counts, retried presence, sole-file redirect. LogsPanel
>   no longer subscribes to `useLogListing`.
> - `readLogsListingMatches` — the find band's data-level backing (match
>   ids in listing order under the same universe/filter/sort; a shared
>   `LogsListingDescriptor` keeps it and the row query on one universe).
>   Folders/pending match locally; display *ordering* of matches still
>   comes from rendered rows and moves to the snapshot key list with
>   pagination.
> - Restore-by-offset (decided over restore-by-loaded-rows): resolve the
>   persisted `selectedRowId` to its offset in the filtered+sorted
>   universe, fetch pages through it, then scroll. A `readLogsListingOffset`
>   seam was pinned here (`a30188e8`, with signature + tests) and later
>   removed as dead code while unwired (DataGrid's `rows.findIndex` restore
>   is correct while pages are complete). Under keys-first snapshots the
>   scan-based implementation is superseded anyway — the offset becomes a
>   key-list lookup on the snapshot (step 5 below), so re-derive from the
>   snapshot service rather than restoring the scan version verbatim.
>
> Still open: chunked listing *ingestion* (the server listing lands in one
> shot, so a cold first sync on a huge dir still waits on that fetch),
> keys-first snapshots + `useInfiniteQuery` paging (phases below), the
> samples listing (still the in-memory `useLogsListingQuery`), and the
> columns schema (`useScoreSchema` / `hasSampleLimits` in
> `grid/columns/hooks.tsx`) — the last full-list subscriber on the list
> page, a candidate for another overview-style aggregate.

The `/tasks`, `/logs`, and `/samples` pages sort and filter via `Condition` /
`OrderBy` types copied from scout. Scout ships the condition to its server,
which compiles it to SQL and returns one page plus a total count; inspect
replicates data into IndexedDB but still reads **entire tables into memory**
and filters/sorts/counts there. This plan moves that work into Dexie queries,
adds infinite scrolling via react-query `useInfiniteQuery`, and keeps the API
client interface unchanged (the query layer sits *above* the api, unlike
scout's). Target UX: scout's transcripts page — cursor-paged rows, a filtered
`total_count` in the footer, `keepPreviousData` across re-filters.

Two design decisions are already settled from prior discussion:

1. **Keys-first snapshots** (not scout-style keyset cursors): one scan per
   `(scope, filter, orderBy)` produces an ordered primary-key list; the count
   is `keys.length` for free; each page is a cheap `bulkGet` of a key slice
   with cursor `{ offset }` into the snapshot. Pages are mutually consistent
   under concurrent replication writes (no dupes/gaps mid-scroll), which
   neither live-offset nor keyset gives us.
2. **Dexie's limits are acceptable.** We are not chasing SQL-grade query
   planning; the win is ordered index iteration, early exit, not
   materializing every record into JS rows, and correct counts.

## Foundation already landed

### Derived columns stored at ingestion (#421)

Listing fields are computed once at write time and stored on the rows —
grid columns project stored values and must never re-derive:

- `Log.derived` (`LogDerived`): `total_tokens`, `duration`, `task_args`,
  `percent_completed`, `sample_limits`, and `scores` (scorer → metric →
  value). Attached by `detailTier()` in
  `apps/inspect/src/client/utils/type-utils.ts`, so the react-query cache
  and IndexedDB share one computation.
- `SampleSummaryRecord.derived` (`SampleDerived`): `tokens`, `input`,
  `target`, `fallbacks`, `scores` (name → raw value). Payloads are
  normalized once via `prepareLogDetails()`; both stores consume the same
  `PreparedLogDetails`.
- Derivation lives in `apps/inspect/src/client/utils/derive.ts` under
  `DERIVE_VERSION`, folded into `DB_VERSION` (`SCHEMA_VERSION * 100 +
  DERIVE_VERSION` in `client/database/schema.ts`) — any derivation change
  invalidates stored rows via the recreate-on-mismatch wipe.
- Deliberately NOT stored: log-level context on sample rows (task / model /
  status / created). It would go stale when the log row changes tier
  (running → success arrives via a preview refresh that doesn't rewrite
  samples). It stays a read-time join — see "sample scans join the logs
  table" below.

### Unified per-origin database (#421)

One `InspectAI` database per origin; `file_path` (a full path/URI) is the
identity, so overlapping dirs (`/logs`, `/logs/important`) share rows and
replicate once. "Current log dir" is a **query scope** — a boundary-safe
prefix (`scopePrefix()` guarantees `/logs/important` ≠ `/logs/important-2`)
threaded through `readLogs`, `readSampleSummaries`, `getCacheStats`,
`clearScope`, and engine seeding. A `sync_scopes` table (keys stored in
`scopePrefix` form; transactional upserts because the DB is cross-tab
shared) records `last_accessed` / `last_synced` per scope — the anchor for
future eviction controls and multi-dir replication (one merged engine taking
a scope set, per prior discussion).

Indexes currently declared (`schema.ts`):

- `logs`: `++id`, `&file_path`, `mtime`, `task`, `task_id`, `depth`,
  `cached_at`, `[depth+file_path]`
- `sample_summaries`: `[file_path+id+epoch]` (PK), `file_path`,
  `summary.completed_at`

Caveat to inherit: **out-of-namespace scopes degrade to cache-only** —
`applyListing()` in `log_data/logsContent.ts` skips listing persistence when
listing names don't live under the scope prefix. The degrade is now an
explicit, session-sticky scope property (`isCacheOnlyListingScope`):
listings for such scopes read the react-query cache instead of the
database. Every other read waits for the session's database
(`sessionDatabase`), so a list mounted before the database has opened
shows its stored rows as soon as it has. Single-file mode never mounts the
log list, so it needs no listing path at all.

### FindBand consolidation (#415)

`FindBandUI` (the presentational band: input, match counter, next/prev) is
now separate from its backing, shared in `packages/react/src/components/`.
The log list uses `FindBandUI` directly with a data-level backing —
`buildSearchIndex` / `findMatches` in
`packages/inspect-components/src/dataGrid/findMatches.ts`, built over **all**
rows. That backing is exactly what breaks under pagination, and now it's a
swappable seam: phase 3 replaces it with a DB-backed matcher without
touching the UI.

### The in-memory engine (now the plan compiler + overlay/samples path)

`apps/inspect/src/app/log-list/listing/`:

- `applyListingQuery.ts` — filter → sort → paginate over in-memory rows.
  Serves the samples listing and the pending-task overlay; `mergeSortedRows`
  (same file) merges the overlay into a db-produced page.
- `planner.ts` — compiles `(filter, orderBy, pagination)` + column accessors
  into a `DatabaseListingPlan` (`matches`/`compare`/`pagination`);
  `readLogsListing` executes it over the scan. No position tiebreak:
  executors sort stably over the scan's listing order (mtime-descending).
- `evaluator.ts` — full `Condition` interpreter (all 16 operators, SQL
  three-valued NULL semantics, LIKE→regex). The plan's `matches`, and later
  the residual predicate once index-backed scans land.
- `useLogsListingQuery.ts` — `useDatabaseLogsListingQuery` is the real
  query hook (queryKey = universe + accessor schema + filter + orderBy +
  pagination; results are async by design, with same-universe placeholders
  and a short transitional `gcTime`, since each key holds a full row list
  until pagination). The accessor-schema slot (`accessorsKey` from
  `useLogListColumns`) exists because the queryFn closes over the column
  accessors, whose score-column semantics (by-metric accessors, numeric
  comparators/filter types) land asynchronously with the scorer schema —
  without it a persisted score-column filter/sort computes against missing
  accessors and never self-corrects. The in-memory `useLogsListingQuery`
  remains for samples. `sortingStateToOrderBy` lives here.
- `combineFilters.ts` — AND-combines persisted per-column `FilterSpec`s into
  one wire `Condition` via the shared `specToCondition`
  (`packages/inspect-components/src/columnFilter/`).

Consumers: `grid/useLogListData.ts` (tasks/logs; splits pinned folders from
files, runs the listing query over files only) and
`shared/samples-grid/SamplesGrid.tsx` (cross-log samples). Both feed the
shared `DataGrid` (`packages/inspect-components/src/dataGrid/DataGrid.tsx`) — TanStack Table +
react-virtual, which **virtualizes rendering but receives the complete
array**; it has no infinite-load mechanism yet.

### Scout's reference implementation

`apps/scout/src/app/server/useServerTranscriptsInfinite.ts`: filter/orderBy/
pageSize in the query key (plus `"transcripts-inv"` sentinels for SSE topic
invalidation), `initialPageParam: undefined`,
`getNextPageParam: (last) => last.next_cursor ?? undefined`,
`placeholderData: keepPreviousData`, `fetchNextPage({ cancelRefetch:
false })` from a scroll-near-end trigger (`checkScrollNearEnd`, threshold
2000px, pageSize 500 — rationale comments in
`apps/scout/src/app/transcripts/constants.ts`). `total_count` returns on
every page; the UI reads `pages[0].total_count`. Server-side it's keyset
pagination with a forced `transcript_id ASC` tiebreaker and a separate
`COUNT(*)` per request — the parts we replace with the keys snapshot.

## Constraints that shape the implementation

**IndexedDB query reality.** One index per query; no index intersection; no
mixed-direction multi-column sort (compound indexes are single-direction;
`.reverse()` flips everything). `contains`/ILIKE filters — the majority —
are unindexable and run as JS `.filter()` predicates over the scan. Nulls,
undefined, and booleans are **absent from IndexedDB indexes**: iterating
`orderBy('mtime')` silently drops rows with no mtime, which the current JS
sort keeps — either union in a null-scan, store sentinels, or scan the
scope's PK range and sort in JS (fine under keys-first, since the scan
happens once per snapshot, not per page).

**Counts are O(n) no matter what.** `count()` is only index-fast on a pure
range; any residual predicate scans. This is *why* keys-first: the one scan
that orders also counts. The logs footer needs **two** counts
(`filteredCount / itemCount`) — the unfiltered one is a cheap scoped
`count()` on the `file_path` range.

**Dynamic score columns can't be index-backed.** `derived.scores` is a
nested map (`score_<scorer>/<metric>` column ids); you can't index a
wildcard path. Sorting/filtering on score columns is always residual — the
scan reads records anyway under keys-first, so this costs nothing extra.

**Sample scans join the logs table.** Filters on task/model/status/created
in `/samples` refer to log-level context that is deliberately not
denormalized. The scan prefetches the scope's log rows (small — one per
log; `readLogRows` exists) into a map and joins in the residual predicate,
mirroring what `samplesListing.ts` already does at read time.

**A column-id → record-field mapping is a new artifact.** The planner needs
to know that column `completedAt` reads `completed_at`, `totalTokens` reads
`derived.total_tokens`, `score_grader/accuracy` reads
`derived.scores.grader.accuracy`, etc., per page. Today `getValue` accessors
live beside React column defs; the queryFn can't depend on those. Extract
the mapping (and each column's `FilterType` for coercion) into plain data
the service layer can own; column defs consume it rather than restating it.

**Refetching during replication.** The sink writes continuously during a
cold sync. Writers do not invalidate listing queries. One listener does
(`logRowsChanged` in `log_data/databaseListings.ts`). Where the list reads
IndexedDB, it runs after every commit that changed log rows
(`OpenDatabase.onLogRowsChanged`, which also hears other tabs, for any log
dir, so a tab showing another dir rescans while this one backfills). Where
the list is served from the in-memory row list, it runs when that list
changes. It refetches one at a time, at most one start per
500 ms, and a change that lands during a refetch starts another when it
finishes. Each refetch starts 100 ms after the change that asked for it,
so the signals one write raises (its commit, the row list, a reset's
signal by hand) are read once. A listing sync applies its deletes, resets
and listing in one commit (`OpenDatabase.applyListing`). The in-memory
row list resets the changed files before that commit, as it always has,
and takes the deletes and the listing in one write after it. So no read
of either sees the files a sync deletes gone before the ones it adds are
there, and a sync whose commit fails changes neither's membership. The
index route opens a dir's only log, so a count of one too few is not
harmless.

A dir served from the row list is the exception on a failed commit: the
database is not its listing's source, so a refused commit is logged and
the row list still takes the change. There a listing that is not the
whole dir's adds to the rows already held, since nothing stored says
which ones it left out.

A sync whose read-back succeeds also retries any list whose read had
failed, since a sync that changes nothing commits nothing. For the same
reason a session's first sync signals the lists itself (`syncLogs`): an
overview says whether its scan began after that sync
(`LogsOverview.synced`), and the index route opens a dir's only log only
from one that did, so rows an earlier session stored never choose it.
Invalidating on each write instead
cancels the in-flight read, and once a scan outlasts the gap between
writes the list stands still for the whole backfill. With paging, an
invalidation refetches **every loaded page**, so consider `maxPages`; the
snapshot scan itself reruns per refetch.

Sample lists (`useSamplesListing`) refresh the same way, from a second
listener (`sampleRowsChanged`) that runs after every commit that wrote
sample summaries, in any dir or tab. That read is not paged, so a tab on
the samples page of a large dir rereads it while another tab backfills.

An open log reads its row and its sample summaries in one transaction
(`useStoredLog`, `OpenDatabase.readLog`), and a third listener
(`storedLogsChanged`) rereads it after every commit that wrote a log row.
Its header and its samples are one result, so a run's final status never
shows without the samples stored with it. The details sink still shows a
fetch in that entry ahead of its commit (`showFetched` in
`logsContent.ts`): without it a log opened during a backfill waits behind
the backfill's writes, 0.4 to 2.3 s on a dir of 8,000-sample logs where
the push shows it in 0.3 to 0.75 s. A write the database refuses puts the
entry back to the stored copy and becomes that log's fetch error.

**Every session has a database.** Dir mode opens the per-origin IndexedDB.
A single-file session holds the same rows in memory
(`OpenDatabase.openInMemory`, a hand-written `MemoryDatabase` with the same
methods). It runs no listing sync, so nothing would tell it that a copy
stored by an earlier visit had gone stale, or that it belonged to a
different file opened under the same relative name. Both databases write
through the record functions in `client/database/records.ts`, and
`database.test.ts` runs against each. What differs is how a file's samples
read back: IndexedDB returns them in key order, one per key, and
`MemoryDatabase` returns the log's own list unchanged, the order a
single-file session has always shown (the default scorer is the first one
met).
`MemoryDatabase` returns its stored records without copying them, so
nothing may change a record in place. A single-file session's fetch engine
is started without the database, having nothing from an earlier visit to
read through to; the sink writes to it and the listings read it.
With no listing sync to prune it, the in-memory database drops a log once
the query cache no longer holds that log's entry
(`onLogLeftCache`), so a page that shows many logs in turn keeps only the
recent ones. A fetch that lands after the entry has gone is not pruned
until the log is next shown and left: that takes a read outliving the
cache's five-minute lifetime, and costs one log's rows.

**Stable tiebreakers.** Every orderBy gets a forced final tiebreaker so
order is total: `file_path` for logs, `[file_path, id, epoch]` for samples
(scout forces `transcript_id ASC` the same way).

**Features that silently assume the full list in memory** — each needs an
explicit answer in phase 3:

- Cmd/F: swap the `buildSearchIndex`/`findMatches` backing behind
  `FindBandUI` for a DB scan (it can reuse the snapshot's key list).
- Sample prev/next navigation: `displayedSamples` in the store is fed from
  displayed rows; with paging, adjacency should come from the snapshot key
  list (it *is* the adjacency list — scout needed a dedicated
  `useAdjacentTranscriptIds` server query for this).
- Selected-row restore/scroll-to (`selectedRowId` in grid state): the row
  may not be in a loaded page — find its offset in the key list, fetch
  through that page.
- Samples progress bar (`completedTaskCount`/`totalTaskCount`) and
  `filteredSampleCount`: currently derived from fully-displayed rows via
  `onDisplayedRowsChange`; become the snapshot count + small scoped
  aggregate queries over the logs table.
- Folders in the logs list are presentation: kept eager and pinned, only
  file rows paginate; footer count stays `folders.length + total_count`.

## Work breakdown

Steps 1 and 3 are landed in their no-pagination form (plan compilation +
`readLogsListing` as the executor; the hook swap — minus `useInfiniteQuery`,
which arrives with step 2's snapshots). Parity tests live in
`log_data/logsListingRead.test.ts`.

1. **Query planner + record evaluation** (pure, heavily testable):
   `(scope, Condition, OrderBy[], columnFieldMap)` → index choice +
   direction + residual predicate (reusing `evaluator.ts` against records) +
   sort comparator for the non-index-sortable cases. Parity tests: same
   fixtures through `applyListingQuery` and the planner path must agree —
   this is the migration safety net (extend
   `app/log-list/listing/listing.test.ts` / `client/database/database.test.ts`).
2. **Snapshot listing service** on `DatabaseService`:
   `getLogsListing(scope, filter, orderBy, pagination)` and
   `getSamplesListing(...)` returning `{ items, total_count, next_cursor }`;
   snapshot = ordered PK list cached per query-key hash (decide: two-tier
   react-query design — a keys+count query that page queries depend on — vs
   a module-level LRU keyed by the query hash; two-tier is more idiomatic).
   Handle snapshot staleness (a key deleted between scan and `bulkGet` →
   drop the hole).
3. **Hook swap**: `useLogsListingQuery` becomes a real `useInfiniteQuery`
   mirroring scout's hook (filter/orderBy/scope in the key, skipToken
   support, `keepPreviousData`); a samples sibling replaces
   `useSamplesListing`'s one-big-page mode (its paged param scaffolding
   already exists). Out-of-namespace scopes fall back to the in-memory
   `applyListingQuery` inside the same queryFn — the hook contract doesn't
   change.
4. **Grid + pages**: port scout's `checkScrollNearEnd` into inspect's
   `DataGrid`, `pages.flatMap(p => p.items)` in `useLogListData` /
   `SamplesGrid`, footer counts from `total_count` + scoped `count()`,
   folders eager.
5. **Long tail**: Cmd/F backing swap, snapshot-based adjacent-sample nav,
   selected-row restore, samples progress aggregates.
6. **Cleanup**: `applyListingQuery` shrinks to the fallback path;
   `evaluator.ts` loses its "delete me" banner (it's now the residual
   predicate); revisit which indexes earn their keep (e.g. is
   `summary.completed_at` the default samples sort index or is the scan +
   JS sort fine at target scale — measure first).

Phase 1→2 order matters less than it looks: 1 and 2 land invisible behind
parity tests; 3+4 flip the pages over; 5 can trail.

## Open questions for the implementer

- Snapshot cache placement (two-tier queries vs side cache) — see step 2.
- Page size / fetch threshold: start with scout's 500 / 2000px and measure.
- `maxPages` on the infinite queries, given invalidation refetches all
  loaded pages.
- Whether any hot sort column deserves denormalization to a top-level
  indexed field later (e.g. `summary.completed_at` already is one) — only
  after measuring; keys-first makes most of this moot.
- Scout reconciliation: `apps/scout/src/query/` still duplicates
  `packages/inspect-common/src/query/` (a noted follow-up, orthogonal to
  this work).
