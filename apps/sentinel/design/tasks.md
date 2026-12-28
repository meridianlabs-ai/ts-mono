# Tasks

The pages that show the tasks the server has, where each came from, what
each asks of an agent, and each of its samples. They implement "Tasks" in
inspect_sentinel's `design/health-ui.md`.

There are two kinds of task, and the list says which each row is:

- **From the tasks folder.** In a file in the server's tasks folder. These
  don't change while the server runs.
- **Registered by an eval.** An eval registered the task when it started.
  The server lists it until its registration expires, so these rows come and
  go.

| Page | Route | Reads |
|---|---|---|
| The list of tasks | `#/tasks` | `GET /api/tasks` (`TasksResponse`) |
| One task | `#/tasks/file/1`, `#/tasks/eval/1` | `GET /api/task?number=1`, `GET /api/eval-task?number=1` (`TaskResponse`) |
| A sample opened on its task's page | `#/tasks/file/1?sample=2`, `#/tasks/eval/1?sample=2` | `GET /api/task/sample?task=1&number=2`, `GET /api/eval-task/sample?task=1&number=2` (`TaskSampleResponse`) |

The tab reads "Tasks" and sits between Calls and Configuration. The
Configuration page has no Tasks card; its Settings card's `tasks` row still
says how many the tasks folder has.

## How text is shown

A task's description, a sample's input and their metadata are shown in full,
under the same access rules as every other page. None of it is trusted for
drawing: a tasks file may hold anything, and an eval's registration comes
from the eval's side.

- **Metadata is shown in the shared grid**, `MetaDataGrid` from
  `@tsmono/inspect-components/content`, as the other viewers show it: a row
  for each entry, and a titled group for each nested object. That grid would
  render a text as markdown, make links and show an image for a data URL, so
  it is wrapped in `ContentTrustProvider value="untrusted"`: every text is
  then shown as written, a link is inert text and an image is withheld. The
  server sends the entries as `[key, value]` pairs, in the order they were
  given, and the page hands them to the grid as an ordered list, so a key
  that reads as a number keeps its place. The grid lists the entries whose
  value is plain first and then, each as a titled group, those that hold
  more entries; each kind stays in the server's order. The grid would also
  read a string that looks like JSON as JSON, and trim one, so the page
  hands it every string already drawn, in a `<pre>`: `"42"`, `"true"`,
  `'{"a": 1}'` and a string with spaces around it are each shown exactly as
  written. A number is handed over drawn too, as the server sent it:
  the grid would round `0.000001` to `0`. The server sends the first entries that fit in 64,000
  characters; where it left some out the page says "The server lists the
  first 3 of 9 metadata entries."
- **Plain text only.** Every other text is a React text node in a `<pre>` that
  wraps, so its own line breaks are kept and nothing in it is read as markup
  or made a link.
- **Long text is cut by the server**, which sends each as `{text, cut}`.
  Where `cut` is true the page says "The server shortened this text. This is
  the first part." A cut description in a list ends with "…".
- **An eval's task name and eval id** are sent only where they look like
  one. Where the server left the name out the page reads "task name hidden",
  as the Sessions page does.
- **A tasks file is named in the list, and its whole path is on the task's
  page.**

## Reading

The list is read again every 5 seconds, as the other lists are, and the
footer's chip follows it: tasks registered by evals come and go. An eval's
task and its open sample are read again the same way, since a sample's
details come and go too. A folder task and its open sample are read once
per visit: nothing in them can change while the server runs. Until the first
answer arrives the request is made again every 5 seconds, and the page says
"Couldn't load the task." meanwhile. One failed request leaves the footer's
chip as it is, as one failed poll does.

A row of the list the app can't read is left out, and the rest are shown
(`withGoodRows` in `api/api-server.ts`). The server sends no whole number a browser can't read exactly: an
eval's epochs larger than that are sent as none, and such a number in
metadata as text.

Every answer carries `since`, when the server began numbering. A task's
number means one task only together with it: a server that starts again
numbers from 1 again, and with other files in its tasks folder the same
number can be another task. A restart is handled as everywhere else
(`sessions.md`, "A server that starts again"): everything read is thrown
away, folder tasks read once included, and a task's page that was open says
"no longer available" in place of another task under the same number.

The open sample's details are read by the Samples card, not by the sample's
row alone: the list draws only the rows in view, and what was read stays
while the row is scrolled out of view and back.

A folder task's number is its place among the folder's tasks by name. An
eval task's number is given by the server when it first lists the task and
kept while that registration stands: an eval that registers the task again
with its samples in other places gets a new number (one that only adds
samples after them keeps it), and so does one whose registration
expired; the two are numbered separately, which
is why the address says `file` or `eval`.

## The list

The shared list page (`list/ListPage.tsx`): the folder's tasks by name, then
those registered by evals. A row opens its task.

| Column | Shows |
|---|---|
| Task | The task's name, or "task name hidden" |
| Source | For a folder task, the name of the file the server loaded it from, such as "weather.yaml"; "eval" for an eval's. Hovering a value says what it means |
| Description | The first 300 characters of what the task asks the agent to do; a dash where none was given |
| Samples | How many samples the task has, or how many of them the eval runs |
| Tools | How many of its own tools a folder task names; a dash for an eval's |

The server lists the first 500 of each kind. Where there are more, the
footer reads "First 1,000 of 1,400 tasks". With no task the page says "No
tasks yet." and how to add one. A task the page can't read is left out of
the rows, and the footer then counts what it shows of what the server sent,
"499 of 500 tasks", with "The server sent 1 task that this page couldn't
read." in a hover tip; where it could read none, the page says that in
place of "No tasks yet."

## One task

One page holds everything about a task, its samples included. There is no
separate page for a sample.

A title block (see "The title block" in `shell.md`) with the task's name,
then "Task from /srv/sentinel/tasks/weather.yaml" (the file's path, with
a button beside it that copies the whole path; a path too long for the line
is cut with an ellipsis and whole in a hover tip, and the button stays in
view after it) or "Task from eval" and the
eval's id. At the right: Samples, and Tools for a folder task or Epochs for
an eval's. Under it, two cards, in the look of the Configuration page's:

- **Task details:** Description; Tools, each as the name the model sees and
  its registry name in brackets (folder tasks only); Metadata, in the shared
  grid. Each says "none" where there is none. The card is as tall as
  what it holds.
- **Samples:** the card's header holds the count and a search box, over a
  line of column headings (#, Sample, Description, Input). Description is
  left out where no sample in the list has one.

The page under the title block scrolls as one: the task's details scroll
away, and the Samples header and column headings then stay at the top, over
the rows.

### A sample's row

A row shows a chevron, the sample's position in the task, its id, and the
start of its description and of its input, each cut to three lines. Where a
sample has no description, that column is empty; where no sample in the list
has one, the column is left out, heading and cells, and Input takes the
room. The server sends the first
300 characters of each; for an input given as chat messages, the text of its
first messages, a line each.

Clicking anywhere on a row opens it in place. The chevron points right on a
closed row and down on an open one, and the row is tinted on hover. An open
row keeps its heading line, in bold, and under it, set in under the id, are
the sample's whole Description, Input and Metadata, read from the sample's
own route when the row is opened. The whole open row is tinted, with no box
inside it, and a pale rule in the accent colour runs down its left edge for
its full height. Clicking the heading
line again closes it. The row is a button (`aria-expanded`), so the keyboard
opens it too. One sample is open at a time.

Only the rows in or near view are drawn (the shared `VirtualList`, which
scrolls in the page's scrolling area), so a task of 1,000 samples scrolls as
one of 10 does.

The address says which sample is open, `#/tasks/file/1?sample=3`, so a link
opens the same one and scrolls the page to it, under the Samples header,
also where the address changes while the task is open. A sample the reader
opens or closes by a click is not scrolled to, but for one case: a click on
a sample below the open one closes that one above it, which would carry the
clicked row up and out of view, so the page scrolls the clicked sample to
under the Samples header. The click is forgotten once
the address moves on, so a link back to that sample scrolls to it again. A number that names no sample
opens none. A sample's old address, `#/tasks/file/1/samples/3`, leads here.

The input is a text, or chat messages. Each message is a bordered block with
who it is from (`system`, `user`, `assistant`, `tool`) over its text. Where
a message held something other than text, the server names it in its place
(`[image]`), and a tool call as `[tool call: name]`. An input of no messages
reads "none". Where the server sent only the first of the messages, or left
some text out, a line under them says so.

A sample of an eval's task usually has a description, input and metadata
only while the eval runs it (an eval that registers samples without saying
which run they belong to leaves them until the registration expires). The
card's header says how many have them (see "Search and count"). A sample
that isn't running shows its position and id alone, in grey and with no chevron, and can't be
opened. Where the eval finishes a sample that is open, its row stays open
and says "The server has this sample's description, input and metadata
only while the eval runs the sample." A folder task's sample the server has no
details for says "The server doesn't have this sample's description, input
and metadata." A sample is asked for by its position, and an answer for
another sample's id is never shown under this one's: it is a failed read,
"Couldn't load the sample.", and the page asks again as it does after any
failed read.
Where a later read of an open sample fails, what was read stays, under
"Couldn't update the sample. It may be out of date."

### Search and count

The search box narrows the list to the samples whose id, description
preview or input preview holds the text typed, whatever its case. There is
no sorting: the samples stay in the task's order. With nothing matching the
page says "No samples match the search." The open sample stays listed
whatever the search: an eval's sample loses the text a search matched as
the eval finishes it, and its row is where the page says so. The text typed is kept for the
task while the page is open, so it is still there on coming back to the task
from another page; a reload clears it.

The card's header says how many samples there are ("8 samples"), or
"Showing 3 of 8 samples" while a search narrows them. For an eval's task the
plain count also says how many the server has details for, "40 samples ·
details for 5", with the hover tip "The server has a sample's description,
input and metadata while the eval runs the sample." The server lists the
first 1,000; where the task has more, the header reads "First 1,000 of 5,000
samples". The page's footer shows no count.

## A task the server doesn't have

A number the server has no task for, an eval's task whose registration
expired, a server that has started again since the page was opened, or an address that
names neither kind of task, says "This task is no longer available." and
that the Tasks page lists the tasks the server has now. The trail still
leads back.
