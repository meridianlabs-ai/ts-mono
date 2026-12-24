# Samples & sessions

The page that lists whose calls the server judged: the samples of evals and
the sessions of agents no eval names, each with what its calls came to. It
implements "Samples and sessions" in inspect_sentinel's
`design/health-ui.md`, and reads `GET /api/runs` (`RunsResponse`), polled
like the Overview's tables. Its route is `#/samples`.

## What it shows

One list, that fills the window under the tabs with a grid and has no
heading, as its tab says which page it is. It is laid out, sorted and
filtered as every list is: see "List pages" in `shell.md`. Until a
column sorts them, the rows are in the server's order: the one whose call
ended latest first. A row links nowhere, as there is no sample detail page.

| Column | Shows | From |
|---|---|---|
| Sample / session | A sample: "weather_report · 4 · epoch 1", with "task not shown" or "id not shown" for a part the server sent none of. A session: "opening:997d1260" where it is known by how its conversation opens, "session:4be19c02" where its caller named it | `named_by`, `task`, `sample_id`, `epoch`, `session` |
| Client | `eval` for a sample, `agent` for a session | `named_by` |
| Eval | The id of the sample's eval; "id not shown" where the server sent none; a dash for a session | `eval_id` |
| Attempt | The number of the latest attempt at the sample; a dash for a session | `attempt` |
| Calls | How many of its calls ended | `calls` |
| Rejected | How many of those the sentinel rejected, or rejected a step of | `rejected` |
| Errors | How many of those the sentinel failed to judge | `errors` |
| Judging time | The sentinel's judging time added up: under a second as one call's is written, "450ms"; from there in whole seconds, rounded down, "12s", "1m 31s" and "2h 4m" | `judging_time` |
| Last call | The day and the time to the second, in the viewer's zone, with the year in a hover tip | `last_call` |
| State | `open`, `terminated` (bold) or `finished` (grey) | `state` |

The server sends counts and times and nothing a call held. A session's name
is never sent: the 8 digits are cut from a digest the server made. It leaves
out a sample's task, id or eval where that doesn't look like what it should
be, and the page says so in the cell. `terminated` in the response, the
count of calls the sentinel ended, is not shown as a column: the State says
whether the latest was one.

**How many.** The server holds 500 at most. Where there have been more, the
bar says how many are listed of how many there have been.

A call is counted under Rejected or Errors at most once, as the Overview's
Calls chart counts it, so the columns add up to the chart's marks.

**Shared with the other pages.** The list, with its bar, its grid, its busy, unread, empty and
stale states, the time
cell, the count cell and the "not shown" words are `list/ListPage.tsx`,
which the Decisions, Tasks and Calls pages use too. How a sample or session
is named is `samples/RunName.tsx`, which the Calls page uses for whose each
call was.

## States

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid |
| Nothing to list | "No call has ended since the server started, so there is no sample or session to list yet.", with no grid and no bar |
| The first answer failed, or was not the shape expected | "The samples and sessions could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.
