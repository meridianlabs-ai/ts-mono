# Calls

The page that lists the most recent model calls that have ended: who made
each, how it ended, and whether it was stopped. It is also where to find
every reject, terminate and error, in this list's columns. It implements "Calls" in
inspect_sentinel's `design/health-ui.md`, and reads `GET /api/calls/recent`
(`EndedCallsResponse`), polled like the Overview's tables. Its route is
`#/calls`; the old `#/decisions` address opens it. (`GET /api/calls` is the
Overview's chart.)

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
| Outcome | How the call ended, one of six (below), with the Calls chart's mark beside it and in bold where the chart marks the call; a hover tip explains it | `outcome`, `mark`, `rejected_steps` |
| Stage | The stage of the step where the sentinel stopped the run, or, for a call that went on, of the first step rejected, in words ("Tool calls"); a dash for a `terminate` that no step of the call made; for an error or a call that was not judged, the stage of the last step started; a dash where there was none | `stopped_at`, `stage` |
| Protocol | The protocol that stopped the run or rejected that step; a dash where there was none, or no protocol returned the decision | `decided_by` |
| Top score | The highest score a configured monitor (one the Overview's Monitors table lists) gave a step in the call, to two places, a replaced step's included; a dash where none gave one | `top_score` |
| Reason | Why a call was not judged, in words (below); a dash for a judged call, and where the server gives no particular reason | `outcome`, `reason` |
| Judging time | How long the sentinel spent judging the call; a dash where the chart counts none | `judging_time` |
| Call | The call's id in the record log; a dash where the server sent none | `call_id` |

The ten columns fit a 1360px window with no sideways scroll. The attempt and
the last step started are on the call's page, not in the list.

**Outcome.** One column says how the call ended:

| Outcome | Means |
|---|---|
| `proceed` | The call went ahead |
| `step rejected` | The call went ahead, but the sentinel rejected one or more of its steps. Shown as "2 steps rejected" where more than one was; the filter value stays `step rejected` |
| `reject` | The sentinel rejected the call |
| `terminate` | The sentinel stopped the run at this call, or the run was stopped or ended before the call arrived or while the call was still open |
| `error` | The sentinel couldn't judge the call: not judged with reason `error`, `judging_timeout` or `busy` |
| `not judged` | The call ended before the sentinel finished judging it, for any other reason |

The filter offers these six and never asks for a blank, as every call has
one. Sorting by Outcome goes in the table's order. A call's steps are counted
over all of them, including any past the 32 the call's page shows.

**Reason.** The server's fixed word is shown in ordinary words, and the
filter offers the same words:

| Server's `reason` | Shown |
|---|---|
| `unreadable` | request or reply unreadable |
| `unregistered` | request not from a registered sample |
| `judging_timeout` | judging timed out |
| `client_timeout` | client timed out |
| `error` | sentinel error |
| `provider_error` | provider error |
| `cut_off` | connection cut off |
| `replaced_attempt` | eval started a new attempt |
| `cancelled` | eval cancelled the request |
| `result_under_review` | a person is reviewing a tool result |
| `expired` | request waited too long |
| `busy` | server busy |
| `completed` | eval ended the attempt or sample |
| `terminated` | run already stopped |
| `other` | nothing: a dash |

A stage is named in words here ("Tool results", "Model input", "Model
output", "Tool calls"), as every page names it. Type, Outcome, Stage and Reason offer their values to pick
from in their filters. The row opens the call's page, whose path has each
step, who decided it and every monitor's score.

**How many.** The server holds 500 at most. Where more have ended, the
footer reads "Latest 500 of 1,912 calls"; otherwise "212 calls", and
"Showing 40 of 500 calls" while a filter hides some.

The server sends nothing a call held: no message, model name, tool call or
its id, explanation or exception. It leaves out a sample's task, id or eval,
or the call's id, where that doesn't look like what it should be.

## States

The list and its states are `list/ListPage.tsx`, shared with the
Sessions and Tasks pages. Its columns are `calls/columns.tsx`, which
an agent's session page and a sample's page list their calls with too.

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid |
| Nothing to list | "No calls have ended since the server started.", with no grid and no count |
| The first answer failed, or was not the shape expected | "Couldn't load the recent calls." |
| An update failed | The last rows, dimmed, and the note "These calls may be out of date: the last update failed." |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.
