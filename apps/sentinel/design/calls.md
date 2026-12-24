# Calls

The page that lists the agent model calls that ended latest: whose each was,
how far it got and what it came to. It implements "Calls" in
inspect_sentinel's `design/health-ui.md`, and reads `GET /api/calls/recent`
(`EndedCallsResponse`), polled like the Overview's tables. Its route is
`#/calls`. (`GET /api/calls` is the Overview's chart.)

## What it shows

One list, that fills the window under the top bar with a grid and has no
heading, as the trail and its tab say which page it is. It is laid out, sorted and
filtered as every list is: see "List pages" in `shell.md`. Until a
column sorts them, the rows are in the server's order, the call that ended
latest first. A row opens the call's own page (`call.md`) by a click or by
Enter. The row is not itself a link here, as its Session cell holds a link
of its own, and the click that ends a drag across a row's text opens
nothing. A call in progress is not listed until it ends; the
Overview's in-flight strip counts those.

| Column | Shows | From |
|---|---|---|
| Ended | The day and the time to the second, in the viewer's zone, with the year in a hover tip | `ended` |
| Type | `eval` for a sample's call, `agent` for a session's; a dash where neither is known | `named_by` |
| Session | Whose call it was: an eval's as "weather_report · 4 · epoch 1" (task, sample id, epoch), an agent's as the Sessions page names it. It links to the session's page where the server still held the session as the call ended. A dash where the call was nobody's | `named_by`, `task`, `sample_id`, `epoch`, `session`, `session_number` |
| Attempt | The number of the attempt at the sample the call was made in; a dash otherwise | `attempt` |
| Stage | The last step of the call the sentinel began; a dash where it began none | `stage` |
| Outcome | `proceed`, `reject`, `terminate` or "not judged", in plain words | `outcome` |
| Reason | Why a call wasn't judged, in the server's word for it; a dash for a judged call, and where the server's word is `other` | `outcome`, `reason` |
| Counted as | What the Calls chart counts the call as: its mark and `reject`, `terminate` or `error`, in bold; a dash where the chart marks nothing | `mark` |
| Judging time | How long the sentinel spent judging the call, as the Decisions page writes it; a dash where the chart counts none | `judging_time` |
| Call | The id the record log names the call by; a dash where the server sent none | `call_id` |

A reply that went on with one of its tool calls rejected reads `proceed`
under Outcome and `reject` under Counted as: the chart counts it as a
reject.

**Filtering.** The page has no filter of its own. Counted as takes the place
of the row of choices it once had: its filter picks rejects, terminates or
errors as the chart counts them, or the calls the chart marks nothing of
("Is blank"). Type, Stage, Outcome, Reason and Counted as offer their
values to pick from in their filters.

**How many.** The server holds 500 at most. Where more have ended, the
footer reads "Latest 500 of 1,912 calls"; otherwise "212 calls", and
"Showing 40 of 500 calls" while a filter hides some.

The server sends nothing a call held: no message, model name, tool call or
its id, explanation or exception. It leaves out a sample's task, id or eval,
or the call's id, where that doesn't look like what it should be.

## States

The list and its states are `list/ListPage.tsx`, shared with the
Decisions and Sessions pages. Its columns are `calls/columns.tsx`, which
an agent's session page and a sample's page list their calls with too.

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid |
| Nothing to list | "No call has ended since the server started.", with no grid and no count |
| The first answer failed, or was not the shape expected | "The recent calls could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.
