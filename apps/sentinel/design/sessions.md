# Sessions

The pages that say who the server has judged calls for: the evals and the
agents no eval names, under each its samples or its calls, and under a
sample its calls. They
implement "Sessions" in inspect_sentinel's `design/health-ui.md`.

A **session** is an eval running one task, or an agent no eval names. Its
**Type** is `eval` or `agent`.

| Page | Route | Reads |
|---|---|---|
| The list of sessions | `#/sessions` | `GET /api/sessions` (`SessionsResponse`) |
| One session | `#/sessions/3` | `GET /api/session?number=3` (`SessionResponse`) |
| One sample | `#/sessions/samples/5` | `GET /api/sample?number=5` (`SampleResponse`) |

All are polled like the Overview's tables. The number in an address is the
one the server gave the session or the sample: a plain count, never used
twice while the server runs. An address never holds a name, a digest, an id
or a token. One call's page, `#/calls/7`, is in `call.md`.

## A server that starts again

A server that starts again counts from 1 again, and nothing read from the
server before it is true of it. One place in the app knows which server the
page is reading (`server/server.ts`), and every request goes through it.

**How a restart is seen.** Almost every answer says when its server began:
the status and the configuration give when the process started; the
sessions, the calls that ended, the tasks, and one session, sample, call,
task or task's sample all give the one instant the server began numbering
(`since`); and each of the Overview's counts gives when its counting began.
The first instant read of each kind is believed. An answer that gives
another instant for the same kind is from a server that started again,
whichever route it came by, so a restart is seen even where the status
has never been read.

**What happens then.** Everything read so far is thrown away together: the
app begins a new, empty query cache and draws the page again from it
(`ServerProvider.tsx`). Nothing is picked out to drop or keep, so no list,
chart, configuration, task or record of the server before can stay on
screen. The answer that showed the restart is not used either: the request
is made again. An answer to a request made before the restart was seen is
refused when it arrives, whatever it says, so a slow request can't put the
old server's answer, or the new server's answer for an old number, on the
page.

**Numbered pages.** A session's, sample's, call's, task's or task sample's
number means one of them on one server only. Each place in the browser's
history is marked with the server being read when the place was first
shown. The mark is in what the router carries at that place (its `state`),
never in the address and never in storage, and the app puts it there itself
(`App.tsx`), so every place gets one however it was reached. A numbered
page whose mark is of a server that has since started again asks nothing
and says the record is no longer available. That is the page that was open
when the restart was seen, and any earlier one the Back and Forward buttons
return to: its number is another's now. A place first shown after the
restart was seen is marked with the new server and loads what that server
has at the number. That covers a row of a list read from the new server,
and an address typed, pasted or bookmarked, including one typed over a page
that says its record is no longer available. A mark also names the page
load that made it. After a reload the app counts its servers from 1 again,
so a mark from before the reload is ignored and the page loads from the
server now read.

A start time that doesn't read as a time is no sign of another server: two
such answers, or one beside a time that does read, count as the same
server.

**What this doesn't catch.** A restart is seen only when an answer shows
it. A numbered address opened in the moment after a restart, before any
answer has shown it, is marked as opened on the old server and says the
record is no longer available once the restart is seen; opening it again
loads it. A reload always starts clean.

## The list

One list, that fills the window under the top bar with a grid and has no
heading, as the trail and its tab say which page it is. It is laid out, sorted and
filtered as every list is: see "List pages" in `shell.md`.

It lists every session the server has seen since it started, of those it
still holds: an eval from the moment it registers its task, before its first
call; an agent from the first of its calls to end. A task in the server's
tasks folder is listed only once an eval runs it. The Tasks page lists the
tasks themselves, the folder's and those evals registered, with what each
asks of an agent (see `tasks.md`). A session's row doesn't link to its task's
page: a session and a task are numbered separately, and the server doesn't
say which task's page is a session's.

Until a column sorts them, the rows are in the server's order: the session
that started latest first. That order never changes for the sessions held,
so a row doesn't move as the page updates.

| Column | Shows | From |
|---|---|---|
| Name | An eval: its task, or "task name hidden" where the server sent none. An agent: "agent 997d1260", a short id made from the session name its caller gave or, without one, from how its conversation opens | `kind`, `task`, `named_by`, `session` |
| State | `active`, after a green dot, where something of it is in progress now; `idle`, muted, otherwise | `in_progress` above zero |
| Type | `eval` or `agent` | `kind` |
| Eval | The eval's id; "id hidden" where the server sent none; a dash for an agent | `eval_id` |
| Samples | How many samples the eval's task has; a dash for an agent, and where the server no longer knows | `samples` |
| Calls | How many of its calls ended | `calls` |
| Rejects | How many of those the sentinel rejected, or rejected a step of | `rejected` |
| Terminates | How many of those ended with `terminate`: the call the sentinel stopped the sample or session at, every later call the sentinel refused because that sample or session had already been stopped, and a call still open when the eval ended the sample. An agent the sentinel stopped that makes two more calls counts three | `terminated` |
| Errors | How many of those failed: the server refused the call, or the sentinel failed or ran out of time while judging it | `errors` |
| In progress | An eval: the samples it is running now. An agent, and an eval running a task from the tasks folder (whose samples the server doesn't count): its calls waiting for the model's reply now | `in_progress` |
| Started | When the eval registered its task, or the agent's first call ended | `started` |
| Last call | When a call of it last ended; a dash before the first | `last_call` |

A call is counted under Rejects, Terminates or Errors at most once, as the
Overview's Calls chart counts it, so the columns add up to the chart's
marks.

**Only the active ones.** The list has no control of its own for which
sessions it shows. The State column's filter offers `active` and `idle` to
pick from, and its header sorts the active ones together, as any column's
does.

**Opening a session.** A click on a row, or Enter on it, opens the
session's page. The row is a link to it, so it opens in a new tab as any
link does. The click that ends a drag across a row's text opens nothing, so
an eval's id can be copied from the list.

**How many.** The server holds 250 evals and 250 agents at most. Where there
have been more, the footer reads "500 of 1,234 sessions" (not "Latest": the
server may hold an old eval and not a newer agent), and a hover
tip says what makes way: the limits are one for evals and one for agents,
and when either is full the server removes a session of that kind, a
finished one first and a running one only when every session is running.
Otherwise it reads "212 sessions".

The server sends counts and times and nothing a call held. An agent's name
is never sent: the 8 digits are cut from a digest the server made. It leaves
out an eval's task or id where that doesn't look like what it should be, and
the page says so in the cell.

## One session

A title block, over a list that fills the rest of the window. The trail in
the top bar reads "Sentinel › Sessions › weather_report" and leads back to
the list; the page has no way-back link of its own.

**The title block** is one row (see "The title block" in `shell.md`): the
session's name as the list writes it, large; beneath it "Eval session" and
the eval's id, or "Agent session", then "· started … · last call …" (the
last left out before the first call ends). At the right: Calls, Rejects,
Terminates and Errors.

What is in progress is not in the title block or the footer. The Sessions
list keeps its In progress column, and on an eval's page each sample that is
still running shows "open", with a green dot, in the State column. The word
is "open" and not "running" because that is all the server knows: the eval
has not said the sample is finished, which is also true of a sample whose
eval stopped without saying so.

**How many samples.** The footer counts the samples listed. It reads "5 of
120 sample runs" where the server sends how many runs the eval is to make
(`sample_runs`, the task's samples times its epochs; a sample counts once
for each epoch of it), and "5 samples" where it doesn't, as for a task from
the tasks folder.

**An eval's samples.** The samples of the eval that have had a call end, in
the server's order: the one that started latest first.

| Column | Shows | From |
|---|---|---|
| Sample | The sample's id, or "id hidden" | `sample_id` |
| State | `open` (with a green dot, so a running sample is easy to spot), `terminated` (bold) or `finished` (grey). It stands second, so it is seen without scrolling | `state` |
| Epoch | Its epoch | `epoch` |
| Attempt | The number of the latest attempt at it | `attempt` |
| Calls, Rejects, Terminates, Errors | As the list counts them, for the sample, every attempt together | `calls`, `rejected`, `terminated`, `errors` |
| Judging time | The sentinel's judging time added up: under a second as one call's is written, "450ms"; from there in whole seconds, rounded down, "12s", "1m 31s" and "2h 4m" | `judging_time` |
| Started | When the first of its calls ended | `first_call` |
| Last call | When a call of it last ended | `last_call` |

A sample's row opens the sample's page, as a session's row opens the
session's: the row is a link, a click or Enter opens it, and the click that
ends a drag across its text opens nothing.

**An agent's calls.** The agent's calls that ended, newest first, in the
Calls page's columns (`calls.md`). The Session column is plain here, as it
would link to the page it is on. A call's row opens the call's page
(`call.md`), and is a link to it.

**Where the server keeps fewer.** The server keeps the latest 500 samples
and the latest 500 calls of all sessions together, so a busy server may
hold only some of one session's. Where it does, the footer reads "Latest 50
of this session's 58 calls", and a hover tip says why. For samples whose
count may hold a run twice (`recounted`), the page can't tell whether any
are missing, and the footer says only how many it lists, "4 samples listed",
with a hover tip that earlier ones may no longer be listed.

**A session no longer available.** Where the server holds no session of the
number in the address (it made way for newer ones), where the server has
started again since the page was opened, and where the address holds no
number at all, the page says
"This session is no longer available", with the trail reading "Sentinel ›
Sessions › Session". It is a page, not
an error. A page showing a session says the same once that session makes
way.

## One sample

A title block, over a list that fills the rest of the window, as a
session's page is. The trail reads "Sentinel › Sessions › weather_report ›
Sample 4"; the session's name leads to its page, and is left out where the
server no longer holds the session.

**The title block:** "Sample" and the sample's id, or "id hidden";
beneath it "Epoch 1 · attempt 1 · started … · last call …". At the right:
State, then Calls, Rejects, Terminates and Errors, each as the sample's row
on the session's page has it. The sample's judging time added up is on that
row, and not repeated here.

**The sample's calls.** The sample's calls that ended, every attempt
together, newest first, in the Calls page's columns without Type and
Session: every call listed is this sample's, and the trail says whose that
is. A call's row opens the call's page, which says which attempt it was
made in, and is a link to it.

**How many.** The footer reads "12 calls", or "Latest 2 of this sample's 12
calls" where the server holds fewer of them than the sample has had.

**A sample no longer available** is said as a session's is, with the trail
reading "Sentinel › Sessions › Sample". A sample whose row made way and
then had another call is a new row with a new number, so an older link to
it leads here.

## States

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid; on a session's page, "Loading…" alone |
| No session yet | "No sessions yet. A session appears when an eval registers a task, or when the first call of an agent or of an eval running a task from the tasks folder ends.", with no grid |
| The State filter at `active` with nothing in progress | "No sessions pass the column filters." in the grid |
| An eval before its first call ends | "None of this eval's calls have ended yet, so there are no samples to list." |
| A sample none of whose calls the server still holds | "The server no longer has this sample's calls. It keeps only the most recent calls." |
| The first answer failed, or was not the shape expected | "Couldn't load the sessions.", "Couldn't load the session." or "Couldn't load the sample." |
| An update failed | The last rows, dimmed, and the note "These calls may be out of date: the last update failed." (or sessions, or samples) |

The notice band is not shown on these pages, as the design has it on
Overview and Configuration only.

**Shared with the other pages.** The list is `list/ListPage.tsx`. The
title block and the not-held page of a session, a sample and a call
are `list/Detail.tsx`. How a
session and a call's owner are named is `sessions/RunName.tsx`, which the
Calls page uses too; the columns of a list of calls are `calls/columns.tsx`,
and the four count columns the list and a session's samples share are
`sessions/counts.tsx`.
