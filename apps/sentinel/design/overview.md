# Overview page

Implements "Overview" in inspect_sentinel's `design/health-ui.md`. Its seven
sections are built: the in-flight strip, the Calls chart and, under the
chart in the same card, the judging-time strip, the Decisions table, the
Monitors table, and the Model roles and Endpoints tables. The page is a column of sections. The
Model roles and Endpoints cards share a row: Endpoints keeps 400 pixels and
Model roles takes the rest (`flex: 3 1 720px`, Endpoints `0 1 400px`), so
its Connections notes have room. The two stack when the row can't hold both
at those widths, which are each table's least width (and the Endpoints
header's), so neither table scrolls sideways beside the other; stacked,
Endpoints takes the whole row. With no Endpoints card, Model roles takes the
whole row.

## The in-flight strip

One bordered row of three cells, read from `GET /api/in-flight`
(`InFlightResponse`).

| Cell         | Shows                      | Means                                                                                   |
| ------------ | -------------------------- | --------------------------------------------------------------------------------------- |
| Judging      | A bar and "14 of 60"       | Places taken by calls being judged, against the `max_agent_calls` limit. Up to three tries of one call sent at once share a place                  |
| Generating   | A count                    | Tries sent to the model provider whose reply hasn't finished coming back                |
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
- **Generating** can exceed Judging: a call its client sends three times at
  once is three tries here but one place in Judging.
- **Narrow screens.** The cells wrap; Judging keeps a whole row.

## The Calls chart

A card titled "Calls", read from `GET /api/calls?window=…` (`CallsResponse`).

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
square, reject as an orange circle, errors as a dark triangle, each a small
outline of one size however many the bucket holds; the readout gives the
count. The shapes differ, so they read without colour.
The marks are not links. The Calls page lists the calls the chart counts,
each with the mark the chart gave it, and what stopped it (see
`calls.md`).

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
reason that has nothing to do with traffic. Its count is left out of the
line and the axis scale; the line is held flat across it to the right edge,
at the last whole bucket's rate, so the chart has no empty column there. Its
marks are still drawn, and it can be hovered: the readout says "so far" and
"In progress". Leaving its count out keeps a dip at the right edge from
reading as a fall in traffic, which a dashed or faded last point still would.
The bucket the server started in is treated the same way at the left: the
line is held flat back to the moment counting began, where the hatching
ends.

**Before the server started.** The server counts from when it started, and
`since` says when. Time before that is not zero calls but no data, so it is
hatched across the area and the lanes, with "No data before the server
started at 14:02" (shorter when there is less room). The bucket the start
falls in is counted only from it, so it is left out of the line too, and its
readout says "Counted from 14:02:10".

**A quiet window** shows a flat line at zero and empty lanes. An empty
terminate or errors lane is the normal, healthy state.

**What an error is.** The errors series counts the calls that failed: the
server refused the call, or the sentinel failed or ran out of time while
judging it. Those are the calls not judged with the reason `unreadable`, `unregistered`, `error`, `judging_timeout`, `busy` or `other`.
A call not judged for any other reason ended for a reason outside the server,
as where the client stopped waiting (`client_timeout`), the provider failed
(`provider_error`) or the eval replaced or cancelled the attempt. It is a
call and not an error.

**Failed calls.** Under the chart and the judging-time strip, a block says
which calls of the window failed and why, from the answer's `not_judged`
(`overview/NotJudged.tsx`).

- **The heading** reads "23 of 412 calls failed (6%)", after the errors
  mark, counting every call of the window. The block has a red border, tint
  and heading while any call failed. With none it reads "No failed calls",
  with no red and nothing under it.
- **One line for each reason**, the most calls first: the reason in the
  Calls page's words, its count, and its share of all the window's calls,
  to a whole percent ("<1%" for a sliver). An unreadable call is counted by
  what couldn't be read, so its line reads "unreadable: the body is not
  a JSON object". A reason of `other` reads "no reason given".
- **Calls that ended for a reason outside the server** are in a second block
  beside the first, never red: "7 ended for a reason outside the server",
  with a line for each reason as above. It is left out when there are none.
- The two blocks sit side by side where there is room and stack where there
  is not. While the chart is faded for a new window, they are faded too.

**Reading a bucket.** Hovering anywhere over the chart or the lanes draws a
dashed line at that bucket and a small box with its time span, its calls, and
any terminate, reject or error counts (only the series shown). A finger
dragged sideways across the chart does the same, and its reading stays when
it is lifted; dragging up or down still scrolls the page. The box stays on
the bucket's time when a poll moves the window on, and goes when that bucket
leaves the window. The chart is
also one keyboard stop: focusing it reads the latest bucket, the left and
right arrow keys move a bucket at a time, PageDown and PageUp a tenth of the
window (6 buckets of 60), Home and End go to the first and
last, and Escape hides the box. For screen readers it is a slider whose value
text is what the box says.

**The window choice** lives in the card, for this visit only: a reload or a
visit to Configuration and back starts at 1h. Each
window is its own request, so changing it refetches only the calls, not the
in-flight strip. Until the new window answers, the old window's chart stays,
faded, as are the call count and legend counts in the header, rather than
flashing empty. Each window's last answer is kept for the whole visit.

**Text alternative.** The chart is an image whose label sums up the window:
"Calls over the last hour: 285 calls, 1 terminate, 11 rejects, 2 errors.
Peak 9 per minute at 13:30. Judging time of 270 judged calls: p50 450ms, p95
2.1s.", and says when counting began if that is inside the window. With no
call judged it ends "No calls judged."

**Colours.** The area and line use the primary colours. Terminate is the
reddest colour on the page (`#c1121f`; `#ff4d58` in dark), reject orange
(`#e8590c`; `#ff922b` in dark) and errors the body text colour, so their order
of severity holds in both themes.

**Narrow screens.** The legend and window wrap under the title, the label
gutter narrows, and the x-axis shows fewer labels. Nothing scrolls sideways.

## The judging-time strip

Under the lanes, in the Calls card, from the same answer as the chart.

**What it shows.** How long the sentinel took to judge calls: the time its
client waited while the sentinel judged the call's request and reply. Not a
person's time deciding a call held for review, and not one monitor's own
working time. Only calls that ended with a decision and had at least one
step judged count; a call that failed, was refused as busy, or was decided
without being judged has no judging time. Each bucket says how many calls
it counted ("judged").

**The legend.** "Judging time", then p50 with a solid line and p95 with a
dashed one, each followed by its value over the whole window. With no call
judged in the window both read "none" and there are no lines. On a narrow
screen the two values wrap under the title. The legend is plain text: it
can be selected, and pointing at it reads no bucket.

**The lines.** p50 solid and p95 dashed, one point per bucket, on the
chart's x-axis: the strip sits in the chart's plot column, and the chart's
time labels move under it, so both read against the same ticks and buckets.
Both lines are one colour (the primary colour's text shade); solid against
dashed tells them apart without colour. A bucket with no judged call is a
gap: the lines break there, rather than dropping to zero or being joined
across. A bucket with judged calls between two gaps is drawn as a short
level stroke the width of its bucket (at least 8 pixels), so it never
vanishes.

**Precision and units.** The server reads percentiles from bins of time, so
a value is within about 26% of the exact one. Values are given to two
figures and no more: "450ms", "1.2s", "45s", "3.5m". Times up to two
minutes are in seconds ("90s", "120s"), as the Settings card gives them;
longer ones in minutes. Under a millisecond reads "<1ms". The server's last
bin is 1000 seconds or more, so a value there reads "≥17m".

**The y-axis.** Two labels: a round top time and 0, with a light gridline
at the top. The top is the first of a list of round times (1, 2, 3, 5 ms
and so on to 20m) a little above the slowest p95 drawn. The scale is
linear, as the design asks. With a p95 several times the p50, the p50 line
sits low; the strip is 80 pixels tall so that line still reads and shows
when it moves. A log axis, which would spread the two lines apart, is an
open option.

**Buckets counted only in part**, the current one and the one the server
started in, are not joined to the lines, as the chart leaves them out of
its line; the time before the server started is hatched, as in the
chart. Unlike a count of part of a bucket, a
percentile of part of one is a fair reading, though it may be of only a few
calls, so each such bucket's p50 and p95 are drawn on their own, faint;
they count toward the axis top.

**Reading a bucket.** The chart's readout adds the bucket's judging time
when it has judged calls, such as "12 judged: p50 450ms, p95 2.1s"; the
slider's value text says the same. The dashed cursor runs down through the
strip, and dots mark the bucket's p50 and p95.

**Other behaviour** follows the chart: choosing a series in the legend
doesn't change the strip; while another window loads, or after a failed
update, the strip and its legend values stay, faded; before the first
answer the values are grey placeholders, and a dash if there never was one.

## The Decisions table

Between the Calls card and the Monitors table: what the sentinel has
decided at each stage it judges since the server started
(`/api/decisions`, `DecisionsCard.tsx`). A sentinel made of one rule has no
monitors, and this table is where its work shows.

A row for each stage the sentinel checks, in the order a call passes them
and a call's page lists them, whatever order the server sends: "Tool
results", "Model input", "Model output", "Tool calls", as every page names
a stage. The columns: Checks (how many steps the sentinel judged at the
stage), then Proceed, Modify, Reject and Terminate, the sentinel's own
names for what it decided, then p50 and p95 of the time to judge a step.
The Reject and Terminate headers carry the Calls chart's marks, and a
reject or terminate count above zero is bold. Pointing at the card's title
says "Counted since the server started; these do not follow the Calls
chart's window." Each header has a hover tip in plain words. A call has
several steps, so the counts don't add up to the chart's calls, and the
Checks tip says so.

A sentinel that judges no stage says "This sentinel judges no stage of a
call." Before the first answer the card shows two placeholder
rows. After a failed poll it keeps its rows, faded, under "These counts may
be out of date: the last update failed."

## The Monitors table

A card titled "Monitors" under the Decisions card, read from `GET /api/monitors`
(`MonitorsResponse`): one row for each monitor instance and stage it watches, in
the order the server sends, which is the sentinel's configuration order. A
monitor that watches several stages has a row for each. The rows don't sort.

**Since the server started.** These counts cover the server's whole run;
they don't follow the Calls chart's window, and changing the window doesn't
change them. Pointing at the card's title says so: "Counted since the
server started; these do not follow the Calls chart's window."

| Column      | Shows                                                                                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monitor     | The instance name, and under it the registry name where that differs. Two instances with one name, in different places, each show their path too, as "at outer/suspicion". Pointing at each line says what it is; pointing at the name shows the path |
| Stage       | The stage watched, named as every page names a stage: "Model input", "Model output", "Tool calls" or "Tool results"                                   |
| Runs        | Times it ran, however each run ended: the sum of the runs that reported, abstained, failed and were cancelled                                         |
| Failed      | Runs that raised. Red and bold when not zero                                                                                                          |
| Abstained   | Runs that returned no report                                                                                                                          |
| Cancelled   | Runs stopped before they finished, as when another monitor decided first                                                                              |
| p50, p95    | How long the runs that finished took, cancelled runs left out. The server reads these from bins of time, so each is within about 26% of the exact value; they are written as the judging-time strip writes times |
| Mean score  | The mean of the scores it reported, to two places                                                                                                     |
| Scores      | A histogram of those scores, explained below                                                                                                          |
| Last failure| The class of what the last failed run raised and when, such as "TimeoutError · 13:57"                                                                  |

**Numbers** are right-aligned with figures of one width and thousands
separators. Zeros are in the secondary text colour, at its full contrast, so
a count that isn't zero, above all a failure, stands out.

**Nothing to show** is a dimmer grey dash, read as "none" by screen readers: the
times of a monitor no run of which finished, the mean of one that reported
no score, the last failure of one that never failed. A monitor that has
never run is still a row, of zeros and dashes, its name grey.

**The histogram.** Ten bars, one for each tenth of the range 0 to 1 (the
last holds 1.0 too), each as tall as its count against the row's largest, so
the shape reads within a row, not across rows. A count too small to show
gets a bar two pixels tall, so no score is lost to rounding; an empty tenth
has no bar, over a faint baseline. Pointing at a bar gives its range and
count, such as "0.8–0.9: 400 scores". For screen readers the histogram is
an image labelled with how many scores and where most fell: "1,180 scores,
most between 0.8 and 0.9", or "No scores". Neighbouring tenths tied for the
most are given as one range ("most between 0.8 and 1.0"), tenths apart are
each named, and a single score is "1 score, between 0.3 and 0.4". A monitor
that scores outside 0 to 1 (say 0 to 10) has those scores counted at the
nearer end; a small grey "312 outside 0–1" under the bars says how many,
and pointing at it, or the label, explains.

**The last failure** is the exception's class name, then the time in the
viewer's time zone on a 24-hour clock, with the day ("Dec 19, 19:06") when it
isn't today. A long class name is cut short with an ellipsis; pointing at it
shows it whole, and pointing at the time gives the full date and time.
Names, paths and class names come from the sentinel's code and
configuration, and are shown only as text.

**A sentinel with no monitors** shows "none", as the Configuration cards do.

**Narrow screens.** The table keeps its width and scrolls sideways inside
its card, so the page itself never does. The Monitor column stays in place
while the figures scroll under it, with an edge to scroll behind, and on a
phone is narrower, so a few figure columns show beside it; long names wrap
after a slash or underscore. Where the table is wider than its card, the
scrolling box is a keyboard stop, named "Monitors table, counted since the
server started", so it can be
scrolled with the arrow keys, with a focus outline.

## The Model roles table

A card titled "Model roles" under the Monitors card, read from
`GET /api/model-roles` (`ModelRolesResponse`): one row for each judge model role,
in the order the Configuration page lists them, whether or not it has been
called. Pointing at its title says what the Monitors card's says, and the
counts likewise ignore the Calls chart's window.

| Column      | Shows                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| Role        | The role's name. A role never called is grey                                                            |
| Model       | The model it resolves to, wrapping after a slash or underscore                                          |
| Calls       | Calls made through it, however they ended. Where any failed, "3 failed" under them, in the Monitors table's failed red |
| Input, Output | Tokens billed, abbreviated: "88K", "41.2M", at most three figures and one decimal, exact under a thousand. A value that rounds up to the next unit reads in it ("1M", not "1000K"). Pointing at it gives the exact count |
| Connections | The pool's calls in flight, against its limit, as below                                                 |

**Connections.** The server counts the calls its host has begun and not
ended, waiting for a connection or holding one, so the figure can pass the
limit while calls queue.

- *A fixed limit*: a small bar and "9 / 10". Past the limit the number says
  so ("14 / 10") and the bar stays full. At or past the limit the bar is
  amber, as the in-flight strip's Judging bar is: calls are waiting, which
  is worth noticing but not an error. For screen readers it is a `meter`
  whose text gives the true numbers and says "at the limit", or "over the
  limit … the rest wait for one".
- *A limit below 1*, as an operator's mistyped `max_connections: 0`, which
  the server passes on: the figures as they are ("5 / 0"), with no bar,
  which would have no scale. The table still shows, rather than saying the
  roles could not be read.
- *A limit that adapts*: the server doesn't know the limit of the moment, so
  there is no bar, which against the ceiling would read emptier than it is.
  The count stands alone, with "adapts, up to 300" under it.
- *No limit known*, as when the provider's default can't be read: the count,
  with "limit not known" under it.
- Wherever there is no bar, screen readers get the whole reading as text,
  such as "9 calls in flight; the limit adapts, up to 300 connections, and
  its value now isn't known".
- *A shared pool*: roles of one `pool` share its connections and its limit,
  so each shows the same count, with "shared with judge" under it (naming
  every other role in the pool). Pointing at it says the figures are the
  pool's, counting the calls of each. Each row shows the limit the server
  sent for it, so were two roles of one pool ever sent different limits,
  both would show rather than the table being refused.

**Other models.** Calls that named a model with `model=` rather than through
a role are one last row, "Other models", in grey and set off by a rule, with
its calls, failures and tokens and no model or connections. It is left out
when there are none.

**Nothing to show.** "Not available for this host" where the server's host
is not its own and isn't counted (`roles` null), as the Configuration page
says of its model roles; "none" where no role is configured and no other
calls were made. With no role configured but other calls, the table has
only the Other models row.

**Narrow screens.** As the Monitors table: the table scrolls sideways in its
card, the Role column stays in place, and where it overflows the box is a
keyboard stop named "Model roles table, counted since the server started".
On a phone the Role and Model
columns are narrower, so the calls show beside them. The two tables share
this frame, the "Since" header and their cell styles (`OverviewTable.tsx`,
`Tables.module.css`); the card itself is `ModelRoleUseCard.tsx`, named apart
from the Configuration page's `ModelRolesCard`.

## The Endpoints table

A card titled "Endpoints" beside the Model roles card, read from
`GET /api/endpoints` (`EndpointsResponse`): one row for each endpoint monitors may
call with `fetch`, in the order the Configuration page lists them, whether or
not it has been called. Pointing at its title says what the other tables'
titles say.

| Column   | Shows                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------- |
| Endpoint | The endpoint's name, wrapping after an underscore. One never called is grey                              |
| Calls    | Calls made to it, however they ended; a call the host sent again counts once                             |
| Errors   | Calls that raised: refused, not sent, timed out or too large. Red and bold when not zero. A response, whatever its status, is not an error |
| p50, p95 | Call time, with retries, as the Monitors table writes times; a dash where no call was timed, as for an endpoint never called or one whose every call was refused before it was sent |

The design asks for p95 only; p50 fits beside it without crowding even at
the card's least width, and matches the Monitors table, so both are shown.

**When the card shows.** Not at all where the server has no endpoints
(`endpoints` empty); the Configuration page's Endpoints card says "none"
there. Not until the first answer either: whether there are endpoints isn't
known until then, and most servers have none, so Model roles takes the row
while it loads rather than an Endpoints placeholder appearing and going.
Where the server's host isn't its own (`endpoints` null), the card says
"Not available for this host", as the Model roles card does, rather than
being left out, which would read as having no endpoints. Where it has never
had an answer, it says "Couldn't load the endpoints."; after a failed
poll it keeps its rows, faded. A server with no endpoints stays without the card
after a failed poll, as the endpoints can't change while it runs, so an
empty list can't go stale; the footer's chip still reads "Unreachable" once
the read has failed twice in a row.

**Narrow screens.** The shared frame: the table scrolls sideways in its card
with the Endpoint column in place, and where it overflows the box is a
keyboard stop named "Endpoints table, counted since the server started".
The card is `EndpointUseCard.tsx`, named apart from the Configuration page's
`EndpointsCard`.

## Refresh

The strip, the chart and the Decisions, Monitors, Model roles and Endpoints tables poll every 5 seconds, with the status, and again on focus, reconnect and return to the page. There is no control to stop it.

## Loading and errors

These hold for the strip and the chart alike.

- **Before the first answer**: grey placeholders where the counts go and an
  empty bar, at the same size as the loaded strip. The chart shows its empty
  frame at full size, so nothing moves when the data comes.
- **A failed poll after a success**: the last counts stay, in the muted
  text colour, and the bar fades, as does the chart's drawing. The
  footer's chip reads "Unreachable" at once where the status failed too,
  and where only the strip's own request did (an error answer, or an answer
  of the wrong shape) once it has failed twice in a row. No second banner.
- **Never had counts**: a dash in place of each; the chart says "No data";
  the Decisions card says "Couldn't load the decisions.", the Monitors card
  "Couldn't load the monitors.", the Model roles card "Couldn't load the
  model roles.", the Endpoints card "Couldn't load the endpoints."
- **The Monitors table** shows three grey two-line placeholder rows before its first
  answer, and after a failed poll keeps its rows, faded. The Model roles
  table does the same, with one-line rows.
- **An answer of the wrong shape**, for the chart: buckets out of order or
  missing, a count that is not a whole number of at least 0, more marks in a
  bucket than calls, or totals that are not the buckets' sums. For judging
  time: more judged calls than calls, a percentile where none was judged or
  none where some were, a p50 above the p95, or a judging-time field missing.
  For the Monitors table: runs that are not the sum of their four parts,
  other than ten score counts, a count that is not a whole number of at
  least 0, one percentile without the other or a p50 above the p95, a mean
  outside 0 to 1 or present exactly when no score was counted (or missing
  when one was), or a last failure present exactly when none failed (or
  missing when one did). For the Model roles table: more failed calls than
  calls, a count that is not a whole number of at least 0, a limit that is
  not a whole number (any whole number is shown, as above), both a fixed and
  an adaptive limit, pools not numbered from 1 in the order of the roles,
  roles of one pool with different connections or adaptive limits, a role
  named twice, or roles and the other calls not null together. For the
  Endpoints table: more errors than calls, a count that is not a whole
  number of at least 0, one time without the other or a p50 above the p95,
  or an endpoint named twice; calls with no times are read, as the server
  sends them when every call was cancelled or refused before it was sent.
  It is treated as a failed poll.
- **An older server**, without judging time, is answering the wrong shape:
  the app ships inside the server it talks to, built with it, so it never
  meets an older one, and an answer without these fields means something
  is wrong.
