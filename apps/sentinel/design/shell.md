# Shell

The frame every page of the health UI sits in: header, notice band, page
content, footer. It implements "Shell" in inspect_sentinel's
`design/health-ui.md` (step 3.1 of `design/health-ui-plan.md`). It needs no
server change: everything it shows comes from `GET /api/status`
(`StatusResponse`: `serving`, `started`, `host`, `listen`, `notice`).

## What it shows

| Part | Shows | From |
|---|---|---|
| Header, left | Shield icon, "Sentinel › Health" | fixed |
| Header, middle | Tabs: Overview, Configuration | the router |
| Header, right | "Serving" (green) or "Out of service" (red) chip | `serving` |
| | "Up 3d 4h" (omitted if `started` does not parse) | now minus `started` |
| | `host · listen` in monospace | `host`, `listen` |
| Notice band | Warning icon, the notice text, a dismiss button | `notice` |
| Footer, right | "Updated 2s ago", Live / Paused | the status query's last success |

The header and footer stay put; only the content area scrolls.

**Arriving at a page.** Going from one page to another moves the keyboard
focus to the content area, which is named for the page ("Sessions",
"Session", "Calls"; a route gives the name in its handle). So a screen
reader says which page it is, and Tab starts from the top of the page and
not from the top of the window: the row or link that led there is gone.
The first page shown takes no focus. The content area shows no focus ring,
as it is not a control.

## List pages

Sessions, Calls and Decisions are each one list, and a list
fills the content area from edge to edge, with no card and no margin around
it. Overview and Configuration are dashboards and keep their cards and
margins. A route says which it is with `fill` in its handle, as it says
`notice` for the band, and the shell drops the content area's padding for it.

A list is `list/ListPage.tsx`, top to bottom:

| Part | Shows |
|---|---|
| Bar | How many rows are showing of how many there are, where a filter hides some or the server holds fewer than there are; "Clear column filters", while a column is filtered; at the end, the page's own filter, where it has one (Sessions has All / Active). It wraps where the window is narrow. A page with none of these to show has no bar |
| Grid | The rows. It scrolls inside its own area, down through the rows and, where the window is narrower than the columns, sideways. Its header row stays at the top while the rows scroll under it, and the bar stays above it |

- A list has no heading: its tab says which page it is. The page's region is
  named for screen readers, and described by a hidden sentence saying what
  the list is; the grid has its own name.
- The grid is the shared `DataGrid` of `@tsmono/inspect-components`, as
  Inspect's and Scout's lists are, behind this one wrapper. A page gives the
  wrapper its columns: for each, the header and its hover tip, the value it
  sorts and filters by, what the cell shows, and a width.
- **Opening a row.** A row opens nothing unless the page says where a row's
  own page is. Where it does (the Sessions list, a session's samples, every
  list of calls, and a Decisions row whose call is held), a click or Enter
  opens it, and the pointer over a row says so. The row is a link to that
  page too, except on the Calls page, whose rows hold a link of their own.
  On a list where only some rows have a page (Decisions), only those rows
  are links and only they show the pointer.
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
  value in the column ("not shown", or a dash) comes last either way.
- **Filtering.** Each header has a filter, with the conditions that suit the
  column's kind (text, number, time, duration). A row with no value passes
  only "is blank". A column that holds one of a few fixed values (a type, a
  stage, an outcome) is asked differently: whether a row's value is, is not,
  is among or is not among the ones named, with "is" offered first, and the
  value box lists the values to pick from. It is the shared filter's text
  box with its suggestions, as the shared grid has no list of its own to
  pick from. The columns' filters and the page's own filter work together: a
  row shows where it passes all of them. Where none does, the grid says so,
  and names the filters that hide the rows: the page's own, the columns', or
  both.
- A sort and the filters stay as they are while the page updates. They are
  not remembered once the page is left.
- Columns can be made wider or narrower, down to 64 pixels, and dragged
  into another order, as in the shared grid. Neither is remembered.
- **What a screen reader hears.** The grid says how many rows are showing,
  and the sort, when the rows first load and whenever the reader sorts,
  filters or changes the page's own filter. It does not say it again as rows
  arrive with the page's updates, which would be every few seconds. The
  wrapper gives the shared grid these words through its `statusText`.
- A row is one line of fixed height. Text too long for its cell is cut with
  an ellipsis and shown whole in a hover tip. Numbers start at the left of
  their cell: the shared grid does not set them to the right.
- Before the first answer the grid reads "Loading…". Where there are no
  rows at all, or the first answer failed, a line says so, with no grid and
  no bar.
- When an update fails after rows were shown, the rows stay, dimmed, and a
  note for screen readers says they may be out of date.
- In a window too short to show the bar and a few rows (under 15rem of
  content area), the content area scrolls as well, so the grid never
  shrinks to nothing.

## Routes and tabs

The router uses the URL hash (`#/overview`, `#/sessions`, `#/calls`,
`#/decisions`, `#/configuration`), as Scout does, so the server only ever has to serve
`index.html` at `/`. `#/` and any unknown path go to Overview. The tabs
stand in this order: Overview, Sessions, Calls, Decisions, Configuration.
One session's page, `#/sessions/3`, and one sample's, `#/sessions/samples/5`,
are under the Sessions tab, and one call's, `#/calls/7`, is under the Calls
tab; the tab stays marked as current, and the page fills the content area as
a list does.

## Live and Paused

Live is the default. It is React state in the shell, given to pages through
a context, so their polled queries follow it. In Live the status, and a
page's polled data, refetch every 5 seconds. Paused turns off the interval and
the refetch on window focus and reconnect, so the server's values on screen
(chip, host, address, notice) stay as they are. Uptime and "Updated" are
clocks and keep counting. Switching back to Live fetches at once rather than
waiting for the next interval. Paused is not remembered: a reload starts
Live.

"Updated Ns ago" counts up once a second from the last successful fetch. It
keeps counting while Paused, because the data really is getting older. It
counts from the oldest polled data on screen: the status, and the page's own
polled data (Overview's in-flight counts).

## When the server can't be reached

- After a success, a status fetch that gets no answer at all (a network
  failure) leaves everything on screen and the footer reads "Server
  unreachable" (in red) beside "Updated Ns ago". The message clears on the
  next success.
- If the status does answer, but with an error status (such as a 500) or a
  body that isn't the status, or if a page's own polled request fails, the
  footer reads "Update failed" instead: the server is there. That holds for
  any HTTP error, a proxy's 502, 503 or 504 included: the UI port is not
  meant to sit behind a proxy, so any answer means something answered.
- While a failed status is fetched again, the message stays as it was.
- The message sits in a polite live region that is always in the footer, so
  a screen reader announces it when it appears or changes, not on every
  poll.
- If no fetch has ever succeeded, the header shows no chip, uptime or
  address (there is nothing true to show) and the footer reads "Server
  unreachable", or "Update failed" if the status answered wrongly. The page
  content is unaffected.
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
- **What Paused freezes.** The spec says Paused "freezes what is shown". It
  freezes everything the server reported, header included; uptime and
  "Updated" are clocks, not data, and keep counting.
- **Where "unreachable" is said.** The footer, beside "Updated", since that
  is where the age of the data is. The spec does not say.
- **A stale chip.** After a failure the chip keeps its last value; the
  footer message makes clear it is old.
- **The status card from stage 1 is removed.** Its contents now live in the
  header.
- **The tab highlight.** Set directly on the active tab: `#e3eaf1` in light,
  as base.css uses, and `--bs-secondary-bg` in dark, where base.css has no
  value of its own (its dark pill colour is barely visible on the header).
- **The chip in dark.** Its background and border are green or red, and its
  text is the emphasis colour: the theme's green and red text fall just
  under 4.5:1 on VS Code's translucent diff backgrounds.
- **The segmented controls' size.** The window choice, All / Changed and
  Live / Paused use the shared `SegmentedControl` through the app's
  `Choice`, which gives them the design's size without changing the shared
  component: labels at the text size around them, and 28px tall beside the
  Calls legend, 26px in a card header, 24px in the footer.
- **Dark mode needs `@tsmono/theme/vscode`.** In dark, the theme routes
  `--bs-*` through `--vscode-*` values that only that stylesheet defines, as
  Scout and Inspect import it. Without it the header, band and footer had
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
