# Configuration page: Settings card

Implements "Configuration > Left column: Settings" in inspect_sentinel's
`design/health-ui.md`. The right column (Process, Sentinel, Model roles,
Endpoints) is a later step; the page is already a wrapping row of two
columns (60% / 40%, stacking when narrow) with only the left one filled.

## What it shows and where from

Everything comes from `GET /api/configuration` (`UiConfiguration`). The app
has no list of settings of its own: it draws the server's groups, names and
order as sent, so nothing on the "never shown" list can appear unless the
server sends it.

| On screen | From |
|---|---|
| Group heading | `group.name` |
| Setting | `setting.key` |
| Value | `value`; "no limit" when `unlimited`; "none" (grey) when null or an empty list; lists joined with ", "; booleans as true / false; times and sizes in units (below); other numbers as sent |
| Source | `source`; "default" is grey |
| Default | `default` (or "no limit" when `default_unlimited`), only when the value differs from it; blank for `sentinel`, a required option with no default |
| "4 tasks" after `tasks` | `tasks_loaded`, after a space: `/etc/sentinel/tasks 4 tasks` |
| "expires Jan 9 2027" after `tls.cert` | `certificate_expires`, as a UTC date, after a space |

A row is "changed" when its source is known and is not "default"; its value is
bold. The All / Changed control counts rows as drawn. Changed omits groups
with nothing changed; with nothing changed at all it says "Every setting is at
its default." A group with no settings gets no heading; if the server sends
no settings at all, the card says "The server sent no settings."

## Calls where the spec is silent

- **Unset.** The reference writes an unset value as "none"; the app does the
  same, in grey, in both Value and Default.
- **host and port.** Drawn as one row, `host, port` → `127.0.0.1:8900` (an
  IPv6 host in brackets), when both have the same source and a value, and
  their defaults are known. Otherwise they are two rows, so a row never
  claims one source for two settings that came from different places.
- **Started from Python** (`source` null everywhere). The Source and Default
  columns are not drawn and nothing is bold. The All / Changed control is
  hidden: there is nothing to count as changed, and "Changed 0" would claim
  everything is at its default. If only some rows lack a source, all four
  columns stay, and those rows have blank Source and Default and count as
  unchanged.
- **Comparing with the default.** Numbers compare as numbers (`300` and
  `300.0` are equal), lists item by item, and "no limit" only equals "no
  limit". An empty list and null are both shown as "none", so they count as
  equal.
- **Certificate expiry.** Grey normally; amber with "(in N days)" within 30
  days; red and "expired Jan 9 2027" once past, so color is never the only
  signal. The date is UTC, as the notice band writes it. "In N days" rounds up
  (anything under a day is "in 1 day") and is the card's own wording, not the
  notice band's.
- **The tasks count** is plain text for now; it becomes a link when the Tasks
  tab exists. It reads "1 task" for one.
- **Units are the app's.** The server sends plain numbers; the app knows by
  key which are seconds (`judging_timeout`, `review_timeout`, `keepalive`,
  `task_expiry`, `sample_expiry`, `timestamp_window`) and which are bytes
  (`max_body_bytes`), as `sentinel serve --help` gives them. Each is written
  in the largest unit that holds it exactly, never rounded: 300 is "5m", 90 is
  "90s", 2592000 is "30d", 67108864 is "64 MiB", 1000 is "1000 bytes". The
  cell's title gives the exact number ("300 seconds"). Defaults are written
  the same way; any other number is shown as sent. The shared formatters
  (`formatTime`, `fmtCompactDuration`, `formatBytes`) round, so the module
  has its own.

## Data and refresh

The configuration cannot change while the server runs, so it is fetched once
per page load: the query never goes stale (so focus, reconnect and returning
to the tab do not refetch it), has no interval, and is never dropped from the
cache while the page is open. Live / Paused does not touch it. The
footer's "Updated" still follows the status only. A 401 goes to login through
the query client, as for the status.

Loading and errors show inside the card: "Loading settings…" first, then
either the table or "Could not load the settings" with the reason and a Try
again button (there is no poll to retry for you). A 5xx or network failure is
retried once, after a second, before the error shows. A 401 or other 4xx is
not retried, nor is an answer of the wrong shape, which would only come back
the same.

## Narrow screens

As the spec says, the table keeps a minimum width (560px) and scrolls
sideways inside its card; the page itself never scrolls sideways. The card
header wraps the control under the title when it has to. The body's 450px
minimum, inherited from Scout's scaffold, is gone, so at 400px nothing on the
page scrolls sideways.
