# Decisions

The page that lists single events: the latest steps the sentinel rejected or
ended a run at, and the latest calls it failed to judge, newest first. It
implements "Decisions" in inspect_sentinel's `design/health-ui.md`, and reads
`GET /api/decisions/recent` (`RecentEventsResponse`), polled like the
Overview's tables.

## What it shows

One card, "Recent decisions", with one table.

| Column | Shows | From |
|---|---|---|
| Time | The day and the time to the second, in the viewer's zone; the year in a hover tip | `at` |
| What | The Calls chart's mark and `reject`, `terminate` or `error`; an error says why where that adds anything (`judging_timeout`, `busy`) | `kind`, `reason` |
| Stage | The step's stage; a dash for an error | `stage` |
| Decided by | The protocol that first returned the decision; a dash where none did | `decided_by` |
| Monitors | Each monitor that reported on the step, with its score to two places | `monitors` |
| Judging | How long the sentinel took to judge the step | `judging_time` |
| Call | The id the record log names the call by; a dash where the server kept none | `call_id` |

The page shows what happened and never what was said. The server sends no
message, tool call, explanation or exception, so there is nothing to hide
here; the explanation of a decision is in the record log, found by the call.

**The filter.** A control in the card's header shows all rows or one kind,
each with its count among the events held. It is the page's own state, not
the address's, and goes back to All on leaving the tab. A kind with none says
so in the table's one row. New events arriving keep the kind chosen.

**How many.** The server holds 500 at most. Where older ones have made way, a
line under the table says how many are shown of how many there have been.

**Rows** are keyed by the server's `number` for the event, which it never
gives twice, so a row stays the same row as newer ones arrive above it.

## States

| State | Shows |
|---|---|
| Before the first answer | The card busy, with placeholder rows under the table's header |
| No events | "No rejects, terminates or errors since the server started.", with no table and no filter |
| The first answer failed, or was not the shape expected | "The recent decisions could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.

## Marks

The three marks' colours are in `overview/Marks.module.css`, a class that the
Overview page and this one both put on their root, so the Calls chart, the
Decisions table and this page's rows share them in light and dark.
