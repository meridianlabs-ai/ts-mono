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

## Routes and tabs

The router uses the URL hash (`#/overview`, `#/calls`, `#/samples`,
`#/decisions`, `#/tasks`, `#/configuration`), as Scout does, so the server only ever has to serve
`index.html` at `/`. `#/` and any unknown path go to Overview. Only the tabs
that are built are shown (the plan's answer to open question 2); all six of
the reference's are now built, and stand in its order: Overview, Calls,
Samples & sessions, Decisions, Tasks, Configuration.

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
