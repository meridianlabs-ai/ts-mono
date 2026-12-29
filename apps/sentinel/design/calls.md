# Calls

The page that lists the most recent model calls that have ended: who made
each, how it ended, and whether it was stopped. It is also where to find
every reject, terminate, refusal and error, in this list's columns. It implements "Calls" in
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
| Type | `eval` for a sample's call, `agent` for a session's; a dash where neither is known, with the hover tip "The server couldn't tell who made this call" | `named_by` |
| Session | Whose call it was: an eval's as "weather_report · 4 · epoch 1" (task, sample id, epoch), an agent's as the Sessions page names it ("agent 997d1260"). It links to the session's page where the server still held the session as the call ended. A dash where the call was nobody's, with the hover tip "The server couldn't tell who made this call" | `named_by`, `task`, `sample_id`, `epoch`, `session`, `session_number` |
| Outcome | How the call ended, one of seven (below), with the Calls chart's mark beside it and in bold where the chart marks the call; a hover tip explains it | `outcome`, `mark`, `rejected_steps` |
| Stage | The stage of the step where the sentinel stopped the run, or, for a call that went on, of the first step rejected, in words ("Tool calls"); a dash for a `terminate` that no step of the call made; for a refused call, an error or a call that was not judged, the stage of the last step started; a dash where there was none | `stopped_at`, `stage` |
| Protocol | The protocol that stopped the run or rejected that step; a dash where there was none, or no protocol returned the decision | `decided_by` |
| Top score | The highest score a configured monitor (one the Overview's Monitors table lists) gave a step in the call, to two places, a replaced step's included; a dash where none gave one | `top_score` |
| Reason | Why a call was not judged, in words (below), and for a call the server couldn't read, what it couldn't read; in red for a call that failed; a dash for a judged call. A hover tip gives the whole text | `outcome`, `reason`, `unreadable_code`, `unreadable_detail`, `failure` |
| Judging time | How long the sentinel spent judging the call; a dash where the chart counts none | `judging_time` |
| Call | The call's id in the record log; a dash where the server sent none | `call_id` |

The ten columns fit a 1360px window with no sideways scroll. The attempt and
the last step started are on the call's page, not in the list.

**Outcome.** One column says how the call ended:

| Outcome | Means |
|---|---|
| `proceed` | The call went ahead |
| `step rejected` | The call went ahead, but the sentinel rejected one or more of its steps. Shown as "2 checks rejected" where more than one was; the filter value stays `step rejected` |
| `reject` | The sentinel rejected the call |
| `terminate` | The sentinel stopped the run at this call, or the run was stopped or ended before the call arrived or while the call was still open |
| `refused` | The server turned the call away: it couldn't read the request or the reply, the request wasn't from a registered sample, the server was at its limit, or it gave no reason. Not judged with reason `unreadable`, `unregistered`, `busy` or `other`. It has the errors mark |
| `error` | The sentinel raised an error or ran out of time while judging the call. Not judged with reason `error` or `judging_timeout`. It has the errors mark |
| `not judged` | The call ended for a reason outside the server, such as the client or the provider, before the sentinel finished judging it |

The filter offers these seven and never asks for a blank, as every call has
one. `refused` and `error` both count among the Calls chart's errors, and among
a session's where the server knows whose the call was. Sorting by Outcome goes in the table's order. A call's steps are counted
over all of them, including any past the 32 the call's page shows.

**Reason.** The server's fixed word is shown in ordinary words. The filter
offers the same words and picks by the kind of reason, so "request or reply
unreadable" finds every unreadable call, whatever it couldn't read:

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
| `other` | no reason given; the filter has no entry for it |

A call the server couldn't read says what it couldn't read, from
`unreadable_code`: "unreadable: the body is not a JSON object". Where the server
gives an `unreadable_detail`, it follows in brackets: "unreadable: system
prompt content of a kind the server doesn't read (image)". The detail is a
name from a list the server holds, or `unknown`, and never text from the
request or the reply. The words are in `calls/ended.ts`:

| `unreadable_code` | Shown |
|---|---|
| `body_not_json` | the body is not a JSON object |
| `nested_too_deep` | nested deeper than the server reads |
| `no_reader` | no reader for this provider or API |
| `malformed` | a part is missing, of the wrong type or not valid |
| `unparseable` | the provider's format reader couldn't read the content |
| `content_kind` | content of a kind the server doesn't read |
| `system_content_kind` | system prompt content of a kind the server doesn't read |
| `unread_field` | a field the server doesn't read |
| `would_misread` | content the server would read differently from the model |
| `duplicate_field` | a setting given twice, or two that can't go together |
| `unsupported_feature` | an API feature the server doesn't read |
| `tool_unreadable` | a tool the server can't read |
| `provider_kept_content` | content the provider keeps and the server isn't shown |
| `multiple_choices` | more than one choice in the reply |
| `call_arguments` | a tool call's arguments can't be read |
| `inspect_header` | Inspect's headers are missing a part or can't be read |
| `history_mismatch` | the conversation's tool calls, results or tools don't fit together |
| `unknown_request` | a reply to a request the server doesn't hold |
| `mode_mismatch` | the reply isn't the kind the request asked for |
| `provider_stream_error` | the reply ended in an error from the provider |
| `stream_malformed` | the reply's stream doesn't follow the API |
| `stream_incomplete` | the reply's stream ended early |
| `edit_failed` | the sentinel's change couldn't be written into the reply |
| `reply_too_large` | the reply is larger than the server holds |

A stage is named in words here ("Tool results", "Model input", "Model
output", "Tool calls"), as every page names it. Type, Outcome, Stage and Reason offer their values to pick
from in their filters. The row opens the call's page, whose path has each
step, who decided it and every monitor's score.

**How many.** The server holds the latest 500 calls of any kind. On a busy
server those turn over in minutes, so it also holds, for longer, the latest
500 calls the sentinel stopped: calls it rejected, calls it let go ahead
with a check rejected, and calls it ended the run at. Calls that failed are
not held longer: a server that fails many would fill the list with them,
and Overview counts them by reason. The older stopped calls are listed
after the latest, in the same grid. Where more have ended than are held,
the footer reads "Latest 500 of 1,912 calls", or "Latest 500 of 1,912
calls, and 37 older ones the sentinel rejected or stopped" where older
stopped calls are listed too; otherwise "212 calls", and "Showing 40 of 500
calls" while a filter hides some.

The server sends nothing a call held: no message, model name, tool call or
its id, explanation or exception. Why a call couldn't be read is a code and
a detail from the server's own fixed lists. It leaves out a sample's task, id or eval,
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
