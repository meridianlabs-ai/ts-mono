# Tasks

The page that lists the tasks the server holds now: those of its tasks
folder, and those evals registered. It implements "Tasks" in
inspect_sentinel's `design/health-ui.md`, and reads `GET /api/tasks`
(`TasksResponse`), polled like the Overview's tables.

## What it shows

One card, "Tasks", with one table. The rows are in the server's order: the
folder's tasks first, by name, then the tasks evals registered, the latest
used first. The page does not sort or filter them, and a row links nowhere, as
there is no task detail page.

| Column | Shows | From |
|---|---|---|
| Task | The task's name; "name not shown" where the server sent none | `task` |
| Source | `file` or `eval` | `source` |
| Eval | The id of the eval that registered the task; a dash for a file's task; "id not shown" where the server sent none for an eval's task | `eval_id` |
| Samples | How many samples the task has | `samples` |
| Epochs | How many epochs the eval runs each sample; a dash for a file's task | `epochs` |
| Runs in progress | Runs of the task's samples the server counts as in progress; a dash for a file's task | `runs_in_progress` |
| Last used | The day and the time to the second, in the viewer's zone, with the year in a hover tip; a dash for a file's task | `last_used` |
| Expires in | How long the registration is still kept, rounded down ("29d 23h"); "held" while a call waiting for a person keeps it; a dash for a file's task, which is never dropped | `expires_in` |

The server sends a task's name and counts and nothing a sentinel is told of
it: no description, sample, metadata or token. It leaves out the name of an
eval's task, or the eval's id, where that doesn't look like a name or an id,
and the page says so in the cell.

**How many.** The server lists 500 at most. Where it holds more, a line under
the table says how many are listed of how many are held, and in what order.

**Rows** are keyed by their place in the list. The server gives a row no id of
its own (two evals can register one name, and a name can be left out), and a
row holds no state.

## States

| State | Shows |
|---|---|
| Before the first answer | The card busy, with placeholder rows under the table's header |
| No tasks | "This server holds no tasks: none were registered beforehand, and no eval has registered one.", with no table |
| The first answer failed, or was not the shape expected | "The tasks could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The notice band is not shown on this page, as the design has it on Overview
and Configuration only.
