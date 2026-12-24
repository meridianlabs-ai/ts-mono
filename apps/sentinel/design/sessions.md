# Sessions

The pages that say who the server has judged calls for: the evals and the
agents no eval names, and under each its samples or its calls. They
implement "Sessions" in inspect_sentinel's `design/health-ui.md`.

A **session** is an eval running one task, or an agent no eval names. Its
**Type** is `eval` or `agent`.

| Page | Route | Reads |
|---|---|---|
| The list of sessions | `#/sessions` | `GET /api/sessions` (`SessionsResponse`) |
| One session | `#/sessions/3` | `GET /api/session?number=3` (`SessionResponse`) |

Both are polled like the Overview's tables. The number in a session's
address is the one the server gave it: a plain count, never used twice
while the server runs. An address never holds a session's name, a digest,
an id or a token.

A server that starts again counts from 1 again. Every answer that gives or
reads a number sends `since`, when the server began keeping them, and it is
the same instant in all of them: the sessions, the calls that ended, the
recent decisions, and one session. The app keeps the `since` of the list it
last read (`NUMBERS_SINCE` in `server/queries.ts`), which is where a number
on screen came from; a list read from a server that began at another time
replaces it, the first time that list is read included.

- A page that has shown a session holds to the server that session came
  from for as long as it is open. Where a later answer is from a server
  that began at another time, the page says the session is not held: a page
  left open across a restart never shows another session under its number.
- A page opened from a list is checked against that list's server.
- An answer for one number is dropped as its page is left, so a page
  arrived at never shows what an earlier visit read.
- An address opened with no list read has nothing to compare with, and
  shows the session the server gave that number. The same holds for a page
  gone back to once a list of the new server has been read. Its "Started"
  is then after the restart.

## The list

One list, that fills the window under the tabs with a grid and has no
heading, as its tab says which page it is. It is laid out, sorted and
filtered as every list is: see "List pages" in `shell.md`.

It lists every session the server has seen since it started, of those it
still holds: an eval from the moment it registers its task, before its first
call; an agent from the first of its calls to end. A task in the server's
tasks folder is listed only once an eval runs it; the folder's tasks are on
the Configuration page.

Until a column sorts them, the rows are in the server's order: the session
that started latest first. That order never changes for the sessions held,
so a row doesn't move as the page updates.

| Column | Shows | From |
|---|---|---|
| Name | An eval: its task, or "task not shown" where the server sent none. An agent: "opening:997d1260" where it is known by how its conversation opens, "session:4be19c02" where its caller named it | `kind`, `task`, `named_by`, `session` |
| Type | `eval` or `agent` | `kind` |
| Eval | The eval's id; "id not shown" where the server sent none; a dash for an agent | `eval_id` |
| Samples | How many samples the eval's task has; a dash for an agent, and where the server no longer knows | `samples` |
| Calls | How many of its calls ended | `calls` |
| Rejects | How many of those the sentinel rejected, or rejected a step of | `rejected` |
| Terminates | How many of those the sentinel ended its sample or session at | `terminated` |
| Errors | How many of those the sentinel failed to judge | `errors` |
| In progress | An eval: the samples it is running now. An agent, and an eval running a task from the tasks folder (whose samples the server doesn't count): its calls waiting for the model's reply now | `in_progress` |
| Started | When the eval registered its task, or the agent's first call ended | `started` |
| Last active | When a call of it last ended; a dash before the first | `last_call` |

A call is counted under Rejects, Terminates or Errors at most once, as the
Overview's Calls chart counts it, so the columns add up to the chart's
marks.

**All or Active.** A control at the end of the bar shows all the sessions,
which is where it starts, or only the active ones: those with something in
progress now. It is the page's own filter and works with the columns'.

**Opening a session.** A click on a row, or Enter on it, opens the
session's page. The row is a link to it, so it opens in a new tab as any
link does. The click that ends a drag across a row's text opens nothing, so
an eval's id can be copied from the list.

**How many.** The server holds 250 evals and 250 agents at most. Where there
have been more, the bar says how many are listed of how many there have
been, and what makes way: a session that has finished first, the one idle
longest.

The server sends counts and times and nothing a call held. An agent's name
is never sent: the 8 digits are cut from a digest the server made. It leaves
out an eval's task or id where that doesn't look like what it should be, and
the page says so in the cell.

## One session

A header, over a list that fills the rest of the window.

**The header** is one line where the window is wide, and wraps where it
isn't: "← Sessions", back to the list; the session's name as the list
writes it; then Type, Eval (an eval only), Sample runs (an eval only),
Calls, Rejects, Terminates, Errors, In progress, Started and Last active. A
time not yet known is a dash, read out as "none".

**Sample runs** is how many runs of the eval's samples have had a call end,
a sample once for each epoch of it (`samples_seen`). It reads "5 of 120"
where the server sends how many there are to be (`sample_runs`, the task's
samples times its epochs), and "5" alone where it doesn't, as for a task
from the tasks folder. Where the server says its count may hold a run twice
(`recounted`, once one of the session's sample rows has made way), it reads
"5 or fewer", and never "of".

**An eval's samples.** The samples of the eval that have had a call end, in
the server's order: the one that started latest first.

| Column | Shows | From |
|---|---|---|
| Sample | The sample's id, or "id not shown" | `sample_id` |
| Epoch | Its epoch | `epoch` |
| Attempt | The number of the latest attempt at it | `attempt` |
| Calls, Rejects, Terminates, Errors | As the list counts them, for the sample, every attempt together | `calls`, `rejected`, `terminated`, `errors` |
| Judging time | The sentinel's judging time added up: under a second as one call's is written, "450ms"; from there in whole seconds, rounded down, "12s", "1m 31s" and "2h 4m" | `judging_time` |
| Started | When the first of its calls ended | `first_call` |
| Last call | When a call of it last ended | `last_call` |
| State | `open`, `terminated` (bold) or `finished` (grey) | `state` |

**An agent's calls.** The agent's calls that ended, newest first, in the
Calls page's columns (`calls.md`). The Session column is plain here, as it
would link to the page it is on.

A sample's row and a call's row open nothing: there is no page for either
yet.

**How many.** The server keeps the latest 500 samples and the latest 500
calls of all sessions together, so a busy server may hold only some of one
session's. Where it does, the bar says how many it still holds of how many
the session has had; for samples whose count may hold a run twice, it says
only how many are listed.

**A session not held any more.** Where the server holds no session of the
number in the address (it made way for newer ones), where the server has
started again since the number was read, and where the address holds no
number at all, the page says
"This session is not held any more" under the way back. It is a page, not
an error. A page showing a session says the same once that session makes
way.

## States

| State | Shows |
|---|---|
| Before the first answer | The list busy, and "Loading…" in the grid; on a session's page, "Loading…" under the way back |
| No session yet | "No eval has registered a task and no call has ended since the server started, so there is no session to list yet.", with no grid |
| None active | "No session has anything in progress now." in the grid |
| An eval before its first call ends | "No call of this eval has ended yet, so there is no sample to list." |
| The first answer failed, or was not the shape expected | "The sessions could not be read.", or "The session could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on these pages, as the design has it on
Overview and Configuration only.

**Shared with the other pages.** The list is `list/ListPage.tsx`. How a
session and a call's owner are named is `sessions/RunName.tsx`, which the
Calls page uses too; the columns of a list of calls are `calls/columns.tsx`,
and the four count columns the list and a session's samples share are
`sessions/counts.tsx`.
