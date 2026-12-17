# Scout Static Bundle Format (v1)

`scout view bundle` (inspect_scout, Python) produces a directory of static
files that the scout viewer (apps/scout, this repo) can serve read-only from
any static HTTP host — no backend, no wasm. This document is the contract
between the two sides. The TypeScript types in
`apps/scout/src/api/static-http/bundle-format.ts` mirror the manifest schema;
change them in lockstep.

## Design summary

- **Everything is JSON**, compressed with **zstd** where payloads are large
  (`.json.zst` extension, standard zstd frames). The viewer decompresses
  in-app with pure-JS `fzstd`, so no reliance on `Content-Encoding`
  negotiation, which static hosts handle inconsistently.
- **Catalogs are sharded.** Listing metadata (never messages/events) is split
  into shard files of a few thousand rows. The manifest records per-shard
  min/max of the default sort column so the viewer can serve default-order
  pages by fetching only the shards a page needs; the first arbitrary
  filter/sort triggers a one-time parallel load of all shards, cached in
  memory thereafter. Target scale: ~100k transcripts.
- **Detail reads are O(1).** Each transcript (and scan detail) lives in its
  own file addressed purely by id. A transcript deep link still reads the
  newest shard for its prev/next arrows.
- **Scanner dataframes stay Arrow IPC** — the viewer already decodes Arrow
  with pure-JS flechette/arquero, and columnar beats JSON for wide scan
  results.

## Directory layout

```
bundle/
  index.html                 # built viewer; must embed the scout_context tag
  assets/…                   # viewer js/css
  api/
    manifest.json            # entry point (uncompressed)
    config.json              # AppConfig (uncompressed)
    scanners.json            # ScannersResponse; optional
    project-config.json      # ProjectConfig (no etag semantics); optional
    transcripts/
      catalog/
        shard-0000.json.zst  # TranscriptInfo[] — listing columns only
        shard-0001.json.zst
        …
      columns.json           # precomputed distinct values; optional
      items/
        <safe-id>.json.zst   # combined info + content per transcript
    scans/
      catalog/
        shard-0000.json.zst  # ScanRow[]
        …
      columns.json
      items/
        <b64url(scan-path)>/
          status.json                  # Status (uncompressed)
          scanners/<scanner>.arrow     # Arrow IPC dataframe
          details/<scanner>/<uuid>.json.zst
```

All paths inside `manifest.json` are relative to the `api/` directory. The
viewer defaults to `./api` as the base URL, overridable via the
`scout_context` boot tag.

## Boot detection

`index.html` must contain an inline JSON5 script tag; its presence (with
`bundle: true`) switches the viewer into static mode:

```html
<script id="scout_context" type="application/json">
  { "bundle": true, "bundleBaseUrl": "./api" }
</script>
```

## manifest.json

```jsonc
{
  "format": "scout-static-bundle",
  "version": 1,
  "generated_at": "2026-08-03T12:00:00Z", // optional, informational
  "transcripts": { /* CatalogManifest */ },
  "scans": { /* CatalogManifest */ }
}
```

The viewer rejects manifests whose `format` differs or whose `version` is
greater than it supports. Additive changes (new optional fields) do not bump
the version; layout-breaking changes do.

### CatalogManifest

```jsonc
{
  "dir": "file:///transcripts",       // display only; see "Paths in a bundle"
  "id_column": "transcript_id",       // "scan_id" for the scans catalog
  "row_count": 100000,
  "default_order": { "column": "date", "direction": "DESC" },
  "shards": [
    {
      "path": "transcripts/catalog/shard-0000.json.zst",
      "row_count": 5000,
      "min": "2026-01-01T00:00:00Z",  // min/max of default_order.column
      "max": "2026-01-14T09:30:00Z"
    }
    // …
  ],
  "column_values": "transcripts/columns.json" // optional
}
```

**Shard invariants the bundler MUST uphold:**

1. Rows are **globally sorted ascending** by `default_order.column` across
   the shard sequence, using the [value order](#value-order) below. Equal
   values may span shard boundaries; the viewer handles boundary ties via
   the `id_column` tiebreak. The viewer skips shards and stops early using
   this order, so a bundler that sorts any other way (for example, dates as
   timestamps) makes default-order pages drop rows.
2. `min`/`max` are the shard's first and last values for that column, nulls
   included: `min` is `null` whenever the shard holds any null. The viewer
   relies on this to page nulls, so don't compute `min` with a null-skipping
   `MIN()`.
3. `row_count` sums to the catalog's `row_count`.

Recommended shard size: 2,000–5,000 rows (a few hundred KB compressed).
`default_order` should match the viewer's default listing sort
(`date DESC` for transcripts).

Shard content is a JSON array of row objects — `TranscriptInfo` /
`ScanRow` shapes from the server OpenAPI schema, **excluding** content
columns (`messages`, `events`, `events_data`, `timelines`, `attachments`).
Custom metadata stays nested under the row's `metadata` key; the viewer's
filter evaluator resolves a column the row doesn't have through `metadata`.
So every row must carry every schema column, `null` included: a row that
omits a null `model` would filter on `metadata.model` instead.

### Value order

The bundler must sort shards with this order, and the viewer sorts, pages
and compares with it (`scalarCompare` in `condition-eval.ts`):

1. `null`, missing values and `NaN` first.
2. Then numbers, numerically.
3. Then everything else by its text, compared by Unicode code point as
   SQLite, DuckDB and Python do (not by UTF-16 code unit, which puts
   `😀` before `～`): strings as they are, booleans as `true`/`false`,
   objects and arrays as Python `json.dumps` text with its defaults
   (`{"temperature": 0.5}`, `{"k": "\u00e9"}`).

Dates are strings here and are never parsed. That matches the server,
which stores `date` and `timestamp` as text, and it means a catalog that
mixes UTC offsets sorts by the text, not the instant. The bundler must
write each date exactly as the server stores it: a scan's `timestamp` is
the scan store's `datetime.isoformat()` text (`2025-01-01T00:00:00+00:00`),
not pydantic's JSON (`…Z`), or it compares and sorts differently from
live Scout.

### Filter semantics

The viewer evaluates a filter `Condition` with these rules. They follow
Scout's server where its two engines agree:

- A NULL operand makes a comparison unknown, and unknown propagates
  through `AND`/`OR`/`NOT`. `IN (a, NULL)` also matches NULL cells and
  `NOT IN (a, NULL)` excludes them. Empty lists are constants.
- `LIKE`/`ILIKE` treat `\` as an escape (the filter UI escapes `%`, `_`
  and `\` with it), and `%`/`_` match newlines. This is a deliberate
  difference: the server's SQL has no `ESCAPE` clause, so live Scout reads
  a `%` or `_` typed into a "contains" filter as a wildcard.
- `_` matches one code point, so it matches `😀`.
- An operand converts to the cell's type, as SQLite's column affinity
  does. A boolean cell is `0` or `1` (`true` matches `1` and
  `LIKE '1'`). A string operand against a number or boolean cell converts
  when it is decimal text (`" 1 "`, `"1e2"`, but not `"0x10"`), and
  `"true"`/`"false"` match a boolean. A number or boolean operand against a
  text cell compares as its text (`"10" < 9`, `"1" = true`). LIKE patterns
  stay text.
- Object and array cells compare, match and are suggested as `json.dumps`
  text, as the eval-log index, transcript databases and the scan store all
  hold them. So `contains "é"` doesn't match `{"k": "é"}`, whose text is
  `{"k": "\u00e9"}`. The bundler's sort and `columns.json` use the same
  text.

`apps/scout/src/api/static-http/conformance.test.ts` runs a matrix of
requests against a bundle and against live `scout view` on both engines,
and lists each case that differs with one of the causes below.

Live Scout runs on two engines, which don't agree with each other, so a
bundle can't match both. SQLite serves scans and transcripts read from
eval logs; DuckDB serves transcript databases. Where they disagree:

- **Null order.** SQLite, like this order, puts nulls first and numbers
  before text. DuckDB listings also put nulls first in ascending order and
  last in descending order, but DuckDB puts nulls last in distinct value
  lists.
- **Booleans.** SQLite stores them as `0` and `1`: its distinct values
  for a boolean column are `0`/`1`, and the text `"true"` doesn't equal
  a true cell. DuckDB and the viewer keep `true`/`false`.
- **Hex text.** DuckDB converts `"0x10"` to 16 against a number column;
  SQLite and the viewer leave it as text.
- **LIKE case.** SQLite's `LIKE` ignores ASCII case (Scout doesn't set
  `case_sensitive_like`), so `LIKE '%GPT%'` matches `gpt-4` there. DuckDB
  and the viewer keep `LIKE` case-sensitive.
- **ILIKE on non-ASCII text.** SQLite's `LOWER` folds only ASCII, so
  `ILIKE '%é%'` doesn't match `É` there. DuckDB and the viewer fold
  Unicode case, so it does.
- **Numbers as LIKE text.** The viewer reads numbers from JSON, so it
  can't tell a REAL `1.0` from an INTEGER `1`, and prints a number the way
  JavaScript does (`1`, `1e-7`, `100000000000000000000`). SQLite prints a
  REAL as `1.0`, `1.0e-07`, `1.0e+20`; DuckDB rejects LIKE on a numeric
  column. A contains filter on a score can therefore match differently on
  eval-log transcripts. Floats inside object cells hit the same limit:
  `{"t": 1.0}` is `{"t": 1}` in the viewer. JavaScript also moves
  integer-like keys first, so `{"b": 1, "2": 0}` is `{"2": 0, "b": 1}`.

### columns.json

Optional map of column name → sorted distinct values, used for filter
autocomplete without a catalog load:

```json
{ "model": ["claude-3", "gpt-4"], "task_set": ["swe-bench"] }
```

Only include columns whose distinct sets are reasonably small (say ≤1,000
values); omit the file or a column to make the viewer compute distincts from
shards instead.

## Transcript items

`transcripts/items/<safe-id>.json.zst` where `<safe-id>` is the
`transcript_id` with `/` and `\` replaced by `_` (ids are expected to be
UUID-like; the bundler must fail on collisions). Content is the server's
`MessagesEventsResponse` plus the row's `TranscriptInfo` under `info`:

```jsonc
{
  "info": { "transcript_id": "…", "date": "…", /* TranscriptInfo */ },
  "messages": [ /* … */ ],
  "events": [ /* … */ ],
  "events_data": null,      // optional condensed events, as served live
  "timelines": [ /* … */ ],
  "attachments": { "<32-hex-id>": "…" } // optional, resolved client-side
}
```

The viewer also issues `HEAD` requests against item files to answer
"does this transcript exist" without a catalog read.

## Scan items

Directory name is the **base64url (unpadded) encoding of the scan's path
relative to the scans directory** (`group/scan_id=…`), the same encoding
the live server uses in URLs (`encodeBase64Url`). A row's `location` is
`config.json`'s `scans.dir` plus that relative path (`/scans/group/scan_id=…`,
see [Paths in a bundle](#paths-in-a-bundle)), so the viewer's
`toRelativePath(location, scans.dir)` gives the directory name.

- `status.json` — the scan `Status` object.
- `scanners/<scanner>.arrow` — Arrow IPC stream for
  `getScannerDataframe` (LZ4-compressed IPC is fine; the viewer registers an
  LZ4 codec). Bake it with the heavy per-row columns the viewer always
  excludes from grid fetches (`input`, `scan_events`) stripped — the static
  client ignores its `excludeColumns` argument, and those columns are served
  from the per-row detail files instead. `<scanner>` is percent-encoded by
  the viewer when requested; bundlers should keep scanner names
  filesystem-safe.
- `details/<scanner>/<uuid>.json.zst` — one file per result row:

```jsonc
{
  "input": /* ScannerInput.input */,
  "input_type": "transcript",
  "input_data": null,       // optional condensed input events
  "scan_events": [ /* Event[] */ ]
}
```

For a result recorded by reference, `input` and `input_data` are null.
The bundle includes `"input_storage": "reference"` and an `input_error` object
with `reason` set to `"not_resolved"` and a displayable `message`. The viewer
still displays `scan_events`. Copied results and older bundles omit both
reference fields.

## Top-level files

- `config.json` — the `AppConfig` the live server would return from
  `/app-config`, with `transcripts`/`scans` pointing at the bundled dirs
  and every path a placeholder (see below). The viewer doesn't apply the
  project `filter` in it (it is SQL), so the bundler writes only the
  transcripts that pass it, in the catalog and as item files.
- `scanners.json` — `ScannersResponse`; optional (viewer falls back to
  `{ "items": [] }`).
- `project-config.json` — `ProjectConfig`; optional. Editing is disabled in
  static mode regardless.

### Paths in a bundle

A bundle never publishes the build machine's paths. Each local path in a
location field is a placeholder, with these roots:

- A path under the scans, transcripts or project directory is written
  relative to `/scans`, `/transcripts` or `/project`.
- Any other path under the home directory is relative to `/home`.
- Any other absolute local path is `/external/<file name>`.

When roots nest, the longest one wins. The rule covers these location
fields: `config.json`'s `home_dir`, `project_dir`, `transcripts.dir` and
`scans.dir` (as `file:///transcripts` and so on); the manifest's `dir`; a
transcript's `source_uri` and `metadata.log`; a scan's `location` and
`scan_file`; in `status.json`, `location`, `scan_file`, `spec.transcripts`'
location and `transcript_ids`, and the scanners' files; and in scanner
dataframes and detail files, the same transcript and scanner-file fields.
Error messages and tracebacks get the same roots replaced where a path
starts. Remote URIs (`s3://…`), relative paths and transcript content are
published as recorded.

The viewer needs no path mapping: a scan's `location` and `scans.dir` share
the `/scans` root, so the item key comes out of `toRelativePath` as it does
live.

## What static mode does NOT include

No search, no validation sets, no scan launching, no filter-to-code
generation, no live topic updates — the viewer hides these surfaces when it
boots from a bundle (`api.readOnly === true`). Bundlers need not emit any
files for them. `downloadScan` (zip archive) is also unavailable.

## Hosting requirements

Plain static file serving with `GET` and `HEAD`. No range requests, no
custom headers, no `Content-Encoding` configuration. Files are fetched with
same-origin relative URLs, so no CORS setup is needed when the bundle is
served as one tree.
