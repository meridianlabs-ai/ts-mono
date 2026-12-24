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
address is the one the server gave it: a plain count, never used twice. An
address never holds a session's name, a digest, an id or a token.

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
| In progress | An eval: the samples it is running now. An agent: its calls waiting for the model's reply now. A dash for an eval running a task from the tasks folder, whose samples the server doesn't count | `in_progress` |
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
link does.

**How many.** The server holds 250 evals and 250 agents at most. Where there
have been more, the bar says how many are listed of how many there have
been, and what makes way: a session that never made a call first, then the
one idle longest.

The server sends counts and times and nothing a call held. An agent's name
is never sent: the 8 digits are cut from a digest the server made. It leaves
out an eval's task or id where that doesn't look like what it should be, and
the page says so in the cell.

## One session

A header, over a list that fills the rest of the window.

**The header** is one line where the window is wide, and wraps where it
isn't: "← Sessions", back to the list; the session's name as the list
writes it; then Type, Eval (an eval only), Samples (an eval only: how many
have had a call end, "of" how many the task has where the server knows),
Calls, Rejects, Terminates, Errors, In progress (where the server counts
it), Started and Last active.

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
the session has had.

**A session not held any more.** Where the server holds no session of the
number in the address (it made way for newer ones, or the server has
restarted), and where the address holds no number at all, the page says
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
Calls page uses too; the columns of a list of calls are `calls/columns.tsx`.
