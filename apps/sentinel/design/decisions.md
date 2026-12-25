# Decisions

The page that lists single events: the latest steps the sentinel rejected or
ended a run at, and the latest calls it failed to judge, newest first. It
implements "Decisions" in inspect_sentinel's `design/health-ui.md`, and reads
`GET /api/decisions/recent` (`RecentEventsResponse`), polled like the
Overview's tables.

## What it shows

One list, that fills the window under the top bar with a grid and has no
heading, as the trail and its tab say which page it is. It is laid out, sorted and
filtered as every list is: see "List pages" in `shell.md`.

| Column | Shows | From |
|---|---|---|
| Time | The day and the time to the second, in the viewer's zone; the year in a hover tip | `at` |
| Type | The Calls chart's mark and `reject`, `terminate` or `error` | `kind` |
| Reason | Why a call wasn't judged, where the server says more than that it failed (`judging_timeout`, `busy`); a dash otherwise | `reason` |
| Stage | The step's stage; a dash for an error | `stage` |
| Decided by | The protocol that first returned the decision; a dash where none did | `decided_by` |
| Monitors | Each monitor that reported on the step, with its score to two places, side by side on the row's one line; all of them in a hover tip where they don't fit | `monitors` |
| Judging time | How long the sentinel took to judge the step | `judging_time` |
| Call | The id the record log names the call by; a dash where the server kept none | `call_id` |
| Details | `view`, in the link colour, where the row opens its call's page; `not available`, muted, where the call is still in progress or the server no longer keeps it, with a hover tip saying so | `call_number` |

The page shows what happened and never what was said. The server sends no
message, tool call, explanation or exception, so there is nothing to hide
here; the explanation of a decision is in the record log, found by the call.

**Opening a call.** An event's row opens its call's page (`call.md`), where
the event meets the call's row on the Calls page: the server sends the
call's number (`call_number`) once the call has ended and while it still
holds the call. Such a row is a link, opened by a click or Enter. A row
whose call is still going, or has made way, opens nothing; the page updates,
so a call that has just ended gets its link at the next answer. The click
that ends a drag across a row's text opens nothing.

**One type at a time.** The page has no filter of its own above the grid.
The Type column's filter does it: it offers `reject`, `terminate` and
`error` to pick from, and shows the rows whose type is the one picked. Stage
and Reason offer their values the same way. New events arriving keep what
was picked, and the footer says how many rows are showing of those held.

**How many.** The server holds 500 at most. Where older ones have made way, the
footer reads "Latest 500 of 1,234 events".

**Rows** are keyed by the server's `number` for the event, which it never
gives twice, so a row stays the same row as newer ones arrive above it.

## States

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid |
| No events | "No rejects, terminates or errors since the server started.", with no grid and no count |
| The first answer failed, or was not the shape expected | "The recent decisions could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.

## Marks

The three marks' colours are in `overview/Marks.module.css`, a class that the
Overview page and this one both put on their root, so the Calls chart, the
Decisions table and this page's rows share them in light and dark.
