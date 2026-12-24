# Samples & sessions

The page that lists whose calls the server judged: the samples of evals and
the sessions of agents no eval names, each with what its calls came to. It
implements "Samples and sessions" in inspect_sentinel's
`design/health-ui.md`, and reads `GET /api/runs` (`RunsResponse`), polled
like the Overview's tables. Its route is `#/samples`.

## What it shows

One card, "Samples & sessions", with one table. The rows are in the server's
order: the one whose call ended latest first. The page does not sort or
filter them, and a row links nowhere, as there is no sample detail page.

| Column | Shows | From |
|---|---|---|
| Sample / session | A sample: "weather_report · 4 · epoch 1", with "task not shown" or "id not shown" for a part the server sent none of. A session: "opening:997d1260" where it is known by how its conversation opens, "session:4be19c02" where its caller named it | `named_by`, `task`, `sample_id`, `epoch`, `session` |
| Client | `eval` for a sample, `agent` for a session | `named_by` |
| Eval | The id of the sample's eval; "id not shown" where the server sent none; a dash for a session | `eval_id` |
| Attempt | The number of the latest attempt at the sample; a dash for a session | `attempt` |
| Calls | How many of its calls ended | `calls` |
| Rejected | How many of those the sentinel rejected, or rejected a step of | `rejected` |
| Errors | How many of those the sentinel failed to judge | `errors` |
| Judging | The sentinel's judging time added up: "450ms" and "12s" as one call's is written, then "1m 31s" and "2h 4m", rounded down | `judging_time` |
| Last call | The day and the time to the second, in the viewer's zone, with the year in a hover tip | `last_call` |
| State | `open`, `terminated` (bold) or `finished` (grey) | `state` |

The server sends counts and times and nothing a call held. A session's name
is never sent: the 8 digits are cut from a digest the server made. It leaves
out a sample's task, id or eval where that doesn't look like what it should
be, and the page says so in the cell. `terminated` in the response, the
count of calls the sentinel ended, is not shown as a column: the State says
whether the latest was one.

**How many.** The server holds 500 at most. Where there have been more, a
line under the table says how many are listed of how many there have been.

**Rows** are keyed by `number`, which the server gives each row once, so a
row that moves to the top as its next call ends is the same row.

## States

| State | Shows |
|---|---|
| Before the first answer | The card busy, with placeholder rows under the table's header |
| Nothing to list | "No call has ended since the server started, so there is no sample or session to list yet.", with no table |
| The first answer failed, or was not the shape expected | "The samples and sessions could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.
