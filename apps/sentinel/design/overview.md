# Overview page

Implements "Overview" in inspect_sentinel's `design/health-ui.md`. Its first
two sections are built: the in-flight strip and the Calls chart. The page is
a column of sections; the judging-time strip goes under the chart, inside its
card, and the tables under the card.

## The in-flight strip

One bordered row of three cells, read from `GET /api/in-flight`
(`UiInFlight`).

| Cell         | Shows                      | Means                                                                                   |
| ------------ | -------------------------- | --------------------------------------------------------------------------------------- |
| Judging      | A bar and "14 of 60"       | Places taken by calls being judged, against the `max_agent_calls` limit. Up to three tries of one call sent at once share a place                  |
| Running      | A count                    | Tries sent to the model provider whose reply hasn't finished coming back                |
| Human review | A count                    | Calls waiting for a person to decide                                                    |

Each label's tooltip gives the server's state name and that meaning.

- **Judging past the limit.** Replies are always judged, so Judging can read
  more than the limit for a while, such as "62 of 60". The bar is then full
  and never overflows. At or over the limit the bar turns amber: worth
  noticing, not an error. The count keeps its usual colour in both themes
  (the dark theme has no amber text token that reads), so the amber bar and
  the numbers themselves say it. For screen readers the bar is a `meter`
  whose value stops at the limit, and whose text gives the true numbers and
  says "at the limit" or "over the limit".
- **Human review** is the one count a person acts on. When it is above zero
  its cell is tinted blue; at zero its count is grey.
- **Running** can exceed Judging: a call its client sends three times at
  once is three tries here but one place in Judging.
- **Narrow screens.** The cells wrap; Judging keeps a whole row.

## The Calls chart

A card titled "Calls", read from `GET /api/calls?window=…` (`UiCalls`).

**What it counts.** Each model call the proxy sent the server, counted once,
when it ended, in the time bucket it ended in, with how it ended. A call still
being judged, sent on or waiting for a person is not counted yet; the
in-flight strip shows those. So a call and its mark always fall in the same
bucket.

**The header.** "Calls" and the window's count of calls; three legend
buttons, terminate, reject and errors, each with its mark and its count in the
window; and the window: 15m, 1h (the default), 6h, 24h. Clicking a legend
button shows only that series' marks; clicking it again shows all three.
Clicking another while one is shown alone shows that one alone instead. For
screen readers each button is "Show only reject" (and so on), pressed while
its series is the one shown alone, with its count as its description.

**The chart.** A filled area with a line on top: calls per minute in each
bucket. Buckets are 15 seconds for 15m, a minute for 1h, 5 minutes for 6h and
15 minutes for 24h, so a bucket's count is scaled to a rate per minute
(multiplied by 4 for 15-second buckets, divided by 15 for 15-minute ones).
The y-axis has a round top value marked "/ min", its half, and 0, with light
gridlines; the top sits a little above the highest bucket, so a peak never
looks cut off.

**The lanes.** Under the area, on the same time axis: terminate as a red
square, reject as an orange dot (larger when a bucket holds more than one),
errors as a dark triangle. The shapes differ, so they read without colour.
The marks are not links yet; the Decisions tab they will lead to isn't built.

**Time.** The x-axis labels are clock times in the viewer's own time zone,
on a 24-hour clock, at round times. The design asks for five labels; they
are put at round times instead of five even points, which would fall at
times like 13:04 (and 13:04:45 on 15m), so the count depends on where the
round times fall: every 3 minutes for 15m (5 or 6 labels), 15 for 1h, 90 for
6h and 6 hours for 24h (4 or 5 each) at desktop width. A narrow chart uses a
wider step where the labels would crowd, keeping at least three. Labels
follow local time through daylight-saving changes: the hour the clocks skip
has no labels, and the hour they repeat is labelled both times.
On 6h and 24h a label at midnight gives the date instead, such as "Dec 20",
so which day a time is on is never in doubt. A label at an edge is aligned to
the edge, with a small tick at its exact time.

**The bucket now falls in** is counted so far, so its count is low for a
reason that has nothing to do with traffic. It is left out of the line and
the axis scale, and drawn as a faintly shaded column at the right edge. Its
marks are still drawn, and it can be hovered: the readout says "so far" and
"In progress". Leaving it out keeps a dip at the right edge from reading as a
fall in traffic, which a dashed or faded last point still would.

**Before the server started.** The server counts from when it started, and
`since` says when. Time before that is not zero calls but no data, so it is
hatched across the area and the lanes, with "No data before the server
started at 14:02" (shorter when there is less room). The bucket the start
falls in is counted only from it, so it is left out of the line too, and its
readout says "Counted from 14:02:10".

**A quiet window** shows a flat line at zero and empty lanes. An empty
terminate or errors lane is the normal, healthy state.

**Reading a bucket.** Hovering anywhere over the chart or the lanes draws a
dashed line at that bucket and a small box with its time span, its calls, and
any terminate, reject or error counts (only the series shown). A finger
dragged sideways across the chart does the same, and its reading stays when
it is lifted; dragging up or down still scrolls the page. The box stays on
the bucket's time when a poll moves the window on, and goes when that bucket
leaves the window. The chart is
also one keyboard stop: focusing it reads the latest bucket, the left and
right arrow keys move a bucket at a time, Home and End go to the first and
last, and Escape hides the box. For screen readers it is a slider whose value
text is what the box says.

**The window choice** lives in the card, for this visit only: a reload or a
visit to Configuration and back starts at 1h, as Live / Paused does. Each
window is its own request, so changing it refetches only the calls, not the
in-flight strip. Until the new window answers, the old window's chart stays,
faded, as are the call count and legend counts in the header, rather than
flashing empty. Each window's last answer is kept for the whole visit. While
Paused, choosing a window shows what that window last had, however old, and
"Updated" gives its age; a window never fetched on this visit is fetched
once, so there is something to show.

**Text alternative.** The chart is an image whose label sums up the window:
"Calls over the last hour: 285 calls, 1 terminate, 11 rejects, 2 errors.
Peak 9 per minute at 13:30.", and says when counting began if that is inside
the window.

**Colours.** The area and line use the primary colours. Terminate is the
reddest colour on the page (`#c1121f`; `#ff4d58` in dark), reject orange
(`#e8590c`; `#ff922b` in dark) and errors the body text colour, so their order
of severity holds in both themes.

**Narrow screens.** The legend and window wrap under the title, the label
gutter narrows, and the x-axis shows fewer labels. Nothing scrolls sideways.

## Refresh

The strip and the chart poll every 5 seconds, with the status, and follow
the footer's Live / Paused control the same way: Paused stops the interval and the
refetch on focus, reconnect and return to the page; Live fetches at once.

The footer's "Updated Ns ago" gives the age of the oldest data on screen, so
on Overview it is whichever of the status, the strip and the chart was
fetched longer ago. Normally they are fetched together and read the same.

## Loading and errors

These hold for the strip and the chart alike.

- **Before the first answer**: grey placeholders where the counts go and an
  empty bar, at the same size as the loaded strip. The chart shows its empty
  frame at full size, so nothing moves when the data comes.
- **A failed poll after a success**: the last counts stay, in the muted
  text colour, and the bar fades, as does the chart's drawing. If the
  status failed too, the footer says "Server unreachable", as on every
  page; if only the strip's own request failed (an error answer, or an
  answer of the wrong shape), the footer says "Update failed". No second
  banner.
- **Never had counts**: a dash in place of each; the chart says "No data".
- **An answer of the wrong shape**, for the chart: buckets out of order or
  missing, a count that is not a whole number of at least 0, more marks in a
  bucket than calls, or totals that are not the buckets' sums. It is treated
  as a failed poll.
