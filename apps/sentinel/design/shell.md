# Shell

The frame every page of the health UI sits in: top bar, notice band, page
content, footer. It implements "Shell" in inspect_sentinel's
`design/health-ui.md` (step 3.1 of `design/health-ui-plan.md`). It needs no
server change: everything it shows comes from `GET /api/status`
(`StatusResponse`: `serving`, `started`, `host`, `listen`, `notice`).

## What it shows

| Part | Shows | From |
|---|---|---|
| Top bar, left | The trail: shield icon, "Sentinel", then where the page in view is, such as "Sentinel › Sessions › weather_report › Sample 4" | the router, and the page's own answer |
| Top bar, right | Tabs: Overview, Sessions, Calls, Tasks, Configuration | the router |
| Notice band | Warning icon, the notice text, a dismiss button | `notice` |
| Footer, left | How many rows the grid in view has; nothing on Overview and Configuration | the page |
| Footer, right | `host · listen` in monospace | `host`, `listen` |
| | "Up 3d 4h" (omitted if `started` does not parse) | now minus `started` |
| | The chip: "Serving" (green), "Out of service" (red) or "Unreachable" (red) | `serving`, and whether the page could read the server |

The top bar and the footer stay put; only the content area scrolls.

## The trail

The trail says where the page in view is, starting from "Sentinel", which
leads to Overview. Every part but the last is a link; the last is the page
in view, in bold, and is marked as the current page for screen readers,
except on a tab's own page, where the lit tab is what is marked, so that
"current page" is heard once. On a page under a tab (a session, a sample, a
call, a task) the lit tab is marked `aria-current="true"`, not "page". The word "Health" is not in it.

| Page | Trail |
|---|---|
| A tab's own page | Sentinel › Sessions |
| A session | Sentinel › Sessions › weather_report |
| A sample | Sentinel › Sessions › weather_report › Sample 4 |
| A call, opened from its session's or its sample's page, or at an address opened afresh | Sentinel › Sessions › weather_report › Sample 4 › Call (an agent's: Sentinel › Sessions › agent 997d1260 › Call) |
| A call opened from the Calls list | Sentinel › Calls › Call |
| A call whose session the server no longer lists, or that is nobody's | Sentinel › Calls › Call |
| A task, from the tasks folder or registered by an eval | Sentinel › Tasks › swe_fix |

- The tab that is lit is the one the trail starts at, so a call opened from
  Calls keeps Calls lit, and one under its session keeps Sessions.
- **How a call's page knows where it was opened from.** The row that opens
  it passes "calls" along with the navigation, in the
  router's own state for that history entry. It is never in the address and
  never in storage. An address opened afresh carries nothing, so the call is
  shown under its session. Going back and forward, and reloading the same
  history entry, keep it.
- The names in a trail are the ones the pages already show: a session's task
  or "agent 997d1260", "Sample" and the sample's id. They come from the
  same answer the page itself reads. A call's trail also reads the list of
  sessions: the server gives a call its session's number even after it has
  let the session go, and a session the list doesn't have is not linked
  (the call is then under Calls); nor is any session while the list can't be
  read. While the list is still being read the session is linked, so the
  trail doesn't change under the reader; a link to a session the server has
  let go opens "no longer available". Until a page's own answer arrives, and where the server holds nothing of the
  number, the last part reads "Session", "Sample" or "Call". A task the
  server left out reads "task name hidden".
- A name too long for the window is cut with an ellipsis and shown whole in
  a hover tip. The parts in the middle give way first, down to "…", so
  "Sentinel" and the page in view stay readable longest.
- Under 768px the tabs drop to a second line and scroll sideways, and the
  trail has the first line to itself.
- "Sentinel" is the document's one top-level heading. A page of one session,
  sample or call has its name as a second-level heading; lists have none.

**Arriving at a page.** Going from one page to another moves the keyboard
focus to the content area, which is named for the page ("Sessions",
"Session", "Calls"; a route gives the name in its handle). So a screen
reader says which page it is, and Tab starts from the top of the page and
not from the top of the window: the row or link that led there is gone.
The first page shown takes no focus. The content area shows no focus ring,
as it is not a control.

## List pages

Sessions, Calls and Tasks are each one list, and a list
fills the content area from edge to edge, with no card and no margin around
it. Overview and Configuration are dashboards and keep their cards and
margins. A route says which it is with `fill` in its handle, as it says
`notice` for the band, and the shell drops the content area's padding for it.

A list is `list/ListPage.tsx`, top to bottom:

| Part | Shows |
|---|---|
| Grid | The rows. It scrolls inside its own area, down through the rows and, where the window is narrower than the columns, sideways. Its header row stays at the top while the rows scroll under it |
| Footer, left | The count of the grid's rows, which the page puts in the shell's footer (see "The count in the footer") |

- A list has no heading and no bar above the grid: the trail and the lit tab
  say which page it is. The page's region is
  named for screen readers, and described by a hidden sentence saying what
  the list is. That sentence states no order, which the reader can change;
  the grid has its own name, which says the server's order only until the
  reader sorts.
- The grid is the shared `DataGrid` of `@tsmono/inspect-components`, as
  Inspect's and Scout's lists are, behind this one wrapper. A page gives the
  wrapper its columns: for each, the header and its hover tip, the value it
  sorts and filters by, what the cell shows, and a width.
- **Opening a row.** A row opens nothing unless the page says where a row's
  own page is. Where it does (the Sessions list, a session's samples, every
  list of calls, and the Tasks lists), a click or Enter
  opens it, and the pointer over a row says so. The row is a link to that
  page too, except on the Calls page, whose rows hold a link of their own.
  The click that ends a drag across a row's text opens nothing, so that an
  id can be selected and copied.
- **A link in a cell** (a call's session, on the Calls page) is reached with
  Tab and opened with Enter, as any link is; the shared grid leaves a link's
  Enter to the link, and Space on one opens nothing. Each such link on
  screen is its own Tab stop: the grid's arrow keys move between rows, not
  into cells.
- **Sorting.** Clicking a header sorts by that column, upward, then
  downward, then not at all. Until a column sorts them, the rows are in the
  server's order, so they don't move as the page updates. A column sorts by
  its real value: a time by the time, a duration or a count by the number,
  text by its letters with numbers inside it in number order. A row with no
  value in the column ("hidden", or a dash) comes last either way.
- **Filtering.** Each header has a filter, with the conditions that suit the
  column's kind (text, number, time, duration). A row with no value passes
  only "is blank". The filter takes a time to the minute, so a time is
  compared by its minute: "is 10:15" holds for a call that ended at
  10:15:07, and "after 10:15" starts at 10:16. A column that holds one of a few fixed values (a type, a
  stage, an outcome) is asked differently: whether a row's value is, is not,
  is among or is not among the ones named, with "is" offered first, and the
  value box lists the values to pick from. It is the shared filter's text
  box with its suggestions, as the shared grid has no list of its own to
  pick from. A row shows where it passes every column's filter. Where none
  does, the grid says "No calls pass the column filters." (with the list's
  own word for its rows).
- A sort and the filters stay as they are while the page updates.
- **A list is as the reader left it.** Each list has an id that says what it
  lists: `sessions`, `calls`, `tasks`, `session/8/samples`,
  `session/8/calls`, `sample/5/calls`. Its sort, its column filters and how
  far it was scrolled are kept under that id, so opening a row's page and
  coming back, by the browser's Back, the trail or a tab, shows the list as
  it was. Two sessions' lists have different ids and share nothing. This is
  kept in memory for as long as the page is open: a reload starts every list
  again unsorted, unfiltered and at the top. A server that starts again
  clears none of it: the store sits above the part of the app that is drawn
  again then (`server/ServerProvider.tsx`), so the new server's list with
  the same id opens with the old one's sort and filters, and the count and
  "Clear filters" show it. The place scrolled to is a distance from the
  top, so rows that arrived meanwhile push it down by their height. It is
  put back once the rows have arrived, however long the server takes. The
  app keeps all of this in one store (`shell/componentState.ts`), given to
  the shared components at the root; the shared grid's scrolling is put back
  by the shared `useStatefulScrollPosition`.
- Columns can be made wider or narrower, down to 64 pixels, and dragged
  into another order, as in the shared grid. Neither is remembered once the
  page is left.
- **What a screen reader hears.** The grid says how many rows are showing,
  and the sort, when the rows first load and whenever the reader sorts,
  or filters. It does not say it again as rows
  arrive with the page's updates, which would be every few seconds. The
  wrapper gives the shared grid these words through its `statusText`.
- A row is one line of fixed height. Text too long for its cell is cut with
  an ellipsis and shown whole in a hover tip. Numbers start at the left of
  their cell: the shared grid does not set them to the right.
- Before the first answer the grid reads "Loading…". Where there are no
  rows at all, or the first answer failed, a line says so, with no grid and
  no count in the footer.
- When an update fails after rows were shown, the rows stay, dimmed, and a
  note for screen readers says they may be out of date.
- In a window too short to show a few rows (under 15rem of content area), the content area scrolls as well, so the grid never
  shrinks to nothing.

## The count in the footer

The left side of the footer holds exactly one thing: how many rows the grid
in view has. Overview and Configuration have no grid and say nothing there.
A call's page has none either: its Checks card says how many steps it has in
its own header ("5 checks", or "First 128 of 140 checks"; see `call.md`).

| Case | Reads |
|---|---|
| Every row the server has is listed | "212 sessions", "1 call" |
| A filter hides some | "Showing 40 of 500 calls", and a "Clear filters" button while a column is filtered. The button is never shown without the count beside it |
| The server has had more than it keeps | "Latest 500 of 1,912 calls" |
| A session's or a sample's page, where the server has had more of its rows than it keeps | "Latest 50 of this session's 58 calls" |
| An eval's session, where the server says how many runs it is to make | "6 of 40 sample runs" |
| An eval's session, where the server's count of its samples may hold a run twice | "4 samples listed" |

- Where the count is not the plain one, a hover tip says why: the server
  keeps only the most recent rows, of all sessions together, and older ones
  are in the record log where the server writes one.
- The count is never a row of figures: totals of rejects, terminates and
  errors are in the page's title block, and what is in progress is a column.
- The count's side holds no control but the "Clear filters" button: what a
  list shows is chosen in its columns' filters.
- The page renders the count through a portal into the footer (`PageCount`
  in `shell/pageCount.tsx`); the shell hands the footer's element to the
  pages through a context. A page with no rows puts nothing there.
- Under 992px the host and address give way, and under 576px the uptime.
  Under 576px the count's side also wraps: the count keeps its whole width,
  and the "Clear filters" button goes to a line of its own before the count is
  cut.

## The title block

The page of one session, sample or call starts with one row
(`list/Detail.tsx`), about 65px tall, over its grid:

- **Left:** the name, large and flush left ("weather_report", "Sample 4",
  "Call 143"), cut with an ellipsis and whole in a hover tip where it is
  too long (a call's tip gives its record-log id instead). Directly beneath it, one tight line: what it is and its id
  ("Eval session 7Hq2vN4mK", "Agent session", "Epoch 1", "Eval call of
  weather_report · 4 · epoch 1" with the session and sample as links), then
  in a muted colour "· started … · last call …" (a sample: "· attempt 1 ·
  started … · last call …"; a call: "· attempt 2 · ended …"). The line is
  cut with an ellipsis where it is too long; it never wraps to a second row.
- **Right:** the headline figures, each a small label over a larger value.
  A session: Calls, Rejects, Terminates, Errors. A sample: State first, then
  the same four. A call: Outcome, in the Calls page's words and with the
  same mark ("2 checks rejected"; with the reason beside it where the call
  was not judged, "refused · server busy"), and Judging time. A count of
  rejects, terminates or errors has the Calls chart's mark and colour only
  where it is not zero; a zero is muted.
- There is no way-back link in the page: the trail leads back.
- Under 768px the figures drop beneath the name.

## Routes and tabs

The router uses the URL hash (`#/overview`, `#/sessions`, `#/calls`,
`#/tasks`, `#/configuration`), as Scout does, so the server only ever has to serve
`index.html` at `/`. `#/` and any unknown path go to Overview, and the old
`#/decisions` goes to Calls. The
tabs stand in this order: Overview, Sessions, Calls, Tasks, Configuration.
One session's page is `#/sessions/3`, one sample's `#/sessions/samples/5`
and one call's `#/calls/7`; a task's is `#/tasks/file/1` or `#/tasks/eval/1`,
with `?sample=2` where one of its samples is open; each fills the content area as a list does. A
route says where its page is in its handle (`place`), which the top bar
builds the trail and lights the tab from.

## Updating

The status, and each page's own data, are read again every 5 seconds, and
when the window is returned to or the network comes back. The reads go on
while the browser says it is offline (`networkMode: "always"`): the server
is often on this machine, and a read that isn't tried can't fail, which
would leave the chip green over a server that has stopped. An answer from a
server that started at another time throws away everything read from the
server before (`sessions.md`, "A server that starts again"). A request the
server hasn't answered in full within 10 seconds counts as failed
(`REQUEST_TIMEOUT_MS` in `api/api-server.ts`). The 10 seconds run from the
request to the end of the answer's body, so a server that takes requests
and says nothing, or begins an answer and never finishes it, turns the chip
red like one that refuses them. There is no
control to stop this and no "Updated Ns ago": the chip is the one signal of
whether what is on screen is current.

## The chip

The chip at the right of the footer is the only signal of how the server
is.

| Chip | When |
|---|---|
| "Serving", green | The server says it is serving, and the page can read it |
| "Out of service", red | The server says it is not serving |
| "Unreachable", red | The page can't read the server: the latest read of the status failed; or of anything else on screen that is read again every few seconds, and the read before it too; or of something read once, as the settings are, after its one retry. That is a network failure, an error answer, no answer within 10 seconds, or an answer of the wrong shape alike |
| none | Before the first answer |

- "Unreachable" takes the place of the other two for as long as that
  holds, and clears on the next success of the read that failed. While a
  failed read is tried again it stays as it was.
- One failed read among the several a page makes does not turn the chip:
  the next is seconds away, and a chip that went red and green again at
  each would be announced each time. The card or grid whose read failed
  still marks its own figures or rows as out of date at once. The status is
  the exception, as the read that says whether the server is there.
- The host, address and uptime stay as last read while the chip is red. If
  the server has never answered there is nothing true to show, and the chip
  stands alone.
- No band is shown over the page for any of this, and there is no "could
  not refresh" text. A grid keeps its rows, dimmed, with a note for screen
  readers that they may be out of date; Overview's cards mark their figures
  out of date as before.
- The chip sits in a polite live region, named "Server", that is always in
  the footer, so a screen reader hears it when it changes and not on every
  read.
- A 401 still sends the browser to `login`, as before.

## Calls where health-ui.md is silent or open

- **Announcing the notice.** The band sits in a polite live region, named
  "Notice", that is always in the shell, so a notice that first arrives with
  a later poll is announced; dismissing it announces nothing.
- **Notice dismissal** (open question 6): hidden until the notice's text
  changes, kept in memory only. A reload shows it again. A changed notice
  is new news, and the app persists nothing. The shell holds the dismissed
  text, so a page without the band does not forget it.
- **Refresh interval** (open question 3): 5 seconds for the status, which is
  cheap. Each page picks its own interval when it is built.
- **What "Unreachable" covers.** The user asked for the red or green chip
  as the only signal. So one word covers both "no answer at all" and "an
  answer that could not be used", which were two messages before. The
  distinction mattered little to someone watching, and a second message
  would be a second signal.
- **No way to freeze the page.** Live / Paused was removed at the user's
  request. A grid's sort and filters still hold while rows arrive, and rows
  stay in the server's order until sorted, so the page does not jump.
- **The status card from stage 1 is removed.** Its contents now live in the
  footer.
- **The tab highlight.** Set directly on the active tab: `#e3eaf1` in light,
  as base.css uses, and `--bs-secondary-bg` in dark, where base.css has no
  value of its own (its dark pill colour is barely visible on the header).
- **The chip in dark.** Its background and border are green or red, and its
  text is the emphasis colour: the theme's green and red text fall just
  under 4.5:1 on VS Code's translucent diff backgrounds.
- **The segmented controls' size.** The window choice and All / Changed
  use the shared `SegmentedControl` through the app's
  `Choice`, which gives them the design's size without changing the shared
  component: labels at the text size around them, and 28px tall beside the
  Calls legend, 26px in a card header.
- **Dark mode needs `@tsmono/theme/vscode`.** In dark, the theme routes
  `--bs-*` through `--vscode-*` values that only that stylesheet defines, as
  Scout and Inspect import it. Without it the top bar, band and footer had
  no background in dark.
- **No minimum width in dark.** In dark the body has the `vscode-dark` class,
  and the theme gives such a body a 400px minimum, meant for VS Code's
  panels. The shell sets it back to none, so a phone (down to 320px) never
  scrolls sideways, in dark as in light. The theme's other `vscode-*` rules
  change only colours, or style classes the app doesn't use.

## Known limits

- Uptime compares the browser's clock with the server's `started`, so a
  browser clock that is off mis-states it.
- The shell shows no first-load indicator; each page owns its loading state.
