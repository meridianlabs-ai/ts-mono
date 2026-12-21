# Overview page

Implements "Overview" in inspect_sentinel's `design/health-ui.md`. Only its
first section, the in-flight strip, is built. The page is a column of
sections; the Calls chart and the tables will go under the strip.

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

## Refresh

The strip polls every 5 seconds, with the status, and follows the footer's
Live / Paused control the same way: Paused stops the interval and the
refetch on focus, reconnect and return to the page; Live fetches at once.

The footer's "Updated Ns ago" gives the age of the oldest data on screen, so
on Overview it is whichever of the status and the strip was fetched longer
ago. Normally the two are fetched together and read the same.

## Loading and errors

- **Before the first answer**: grey placeholders where the counts go and an
  empty bar, at the same size as the loaded strip.
- **A failed poll after a success**: the last counts stay, in the muted
  text colour, and the bar fades. If the
  status failed too, the footer says "Server unreachable", as on every
  page; if only the strip's own request failed (an error answer, or an
  answer of the wrong shape), the footer says "Update failed". No second
  banner.
- **Never had counts**: a dash in place of each.
