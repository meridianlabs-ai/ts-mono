# Configuration page

Implements "Configuration" in inspect_sentinel's `design/health-ui.md`: one
column of cards, each the full width of the page, in this order: Sentinel,
Model roles, Endpoints, Settings, Process. The Sentinel card is first because
it says what the server is running. The document order is the order on
screen. There is no Tasks card: the tasks have a tab of their own (see
`tasks.md`), and the Settings card's `tasks` row keeps its count.

## Sections

A bar above the cards lists the five sections as buttons
(`nav`, "Configuration sections"). The bar does not scroll: the page fills
the window (the route's `fill` handle) and the cards scroll in a box of their
own beneath it. The section at the top of that box is the current one
(`aria-current`), found with `useScrollTrack`, wherever the box is
scrolled: a later section in view lower down is not the current one. The
last section can't reach the top, so it is the current one only where the
box is scrolled as far as it goes. Clicking a name scrolls its card to the
top of the box and makes it the current one until the reader scrolls from
there, as a section near the end can't reach the top either. Until
the configuration has arrived only the Settings card exists, so the other
four buttons are disabled.

One column is used at every width, because a server can have many model
roles and many endpoints. The cards stop growing at 1440px and stay against the left edge, in line with
the section list and the logo.

## What it shows and where from

Everything comes from `GET /api/configuration` (`ConfigurationResponse`). The app
has no list of settings of its own: it draws the server's groups, names and
order as sent, so nothing on the "never shown" list can appear unless the
server sends it.

| On screen                             | From                                                                                                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Group heading                         | `group.name`                                                                                                                                                                              |
| Setting                               | `setting.key`                                                                                                                                                                             |
| Value                                 | `value`; "no limit" when `unlimited`; "none" (grey) when null or an empty list; lists joined with ", "; booleans as true / false; times and sizes in units (below); other numbers as sent |
| Source                                | `source`; "default" is grey                                                                                                                                                               |
| Default                               | `default` (or "no limit" when `default_unlimited`), only when the value differs from it; blank for `sentinel`, a required option with no default                                          |
| "4 tasks" after `tasks`               | `tasks_loaded`, after a space: `/etc/sentinel/tasks 4 tasks`                                                                                                                              |
| "expires Jan 9 2027" after `tls.cert` | `certificate_expires`, as a UTC date, after a space                                                                                                                                       |

A row is "changed" when its source is known and is not "default"; its value is
bold. The All / Changed control counts rows as drawn. Changed omits groups
with nothing changed; with nothing changed at all it says "Every setting is at
its default." The choice of All or Changed is kept while the page is open,
so it is as it was left on coming back to Configuration. A group with no
settings gets no heading; if the server sends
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
  days (in dark, VS Code's warning colour, since the theme's warning text
  is grey there); red and "expired Jan 9 2027" once past, so color is never the only
  signal. The date is UTC, as the notice band writes it. "In N days" rounds up
  (anything under a day is "in 1 day") and is the card's own wording, not the
  notice band's.
- **The tasks count** is plain text. It reads "1 task" for one. The tasks
  themselves are on the Tasks page.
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
cache while the page is open and the server is the same one. A server that
starts again is read afresh (`sessions.md`, "A server that starts again"). A 401 goes to login through
the query client, as for the status.

Loading and errors show inside the card: "Loading settings…" first, then
either the table or "Couldn't load the settings" with the reason and a Try
again button (there is no poll to retry for you). A 5xx or network failure is
retried once, after a second, before the error shows. A 401 or other 4xx is
not retried, nor is an answer of the wrong shape, which would only come back
the same.

## The other cards

The other four cards read the same `GET /api/configuration` as the Settings
card, so the answer is fetched once. They draw nothing until it has arrived:
the loading message and any error show once, in the Settings card, never five
times. Key and value rows use one label width in every card. Everything is
shown as text: nothing the server sends becomes a link or HTML.

- **Sentinel.** The sentinel as a tree of nested lists. Each monitor or
  protocol shows its instance name, its registry name when that differs, its
  kind, its version when there is one, and the stages it watches as small
  chips. Its params follow as key and value lines, text as itself and
  anything else as compact JSON, cut short with the whole value
  in the tooltip. A node's params flow along one line and wrap. Nested monitors and protocols are indented under the name of
  the param that holds them, such as "monitors". A node whose kind or stages
  the server doesn't know shows none, rather than a guess.
  A link from a call's step (`#/configuration?protocol=gate`) marks that
  protocol in the tree and scrolls it into view; a name the tree doesn't
  have marks nothing. At most one protocol is marked, and never one the
  link might not mean. A sentinel given as one protocol leaves that protocol
  out of the names under it, and the tree doesn't say whether it was, so the
  name is looked for both as written and without the single top protocol;
  where two protocols answer to it, neither is marked. The marked protocol lands below the section bar.
- **Process.** Started (UTC, with how long ago), host, the versions of
  inspect_sentinel, inspect_ai and Python, the record log id ("none" without
  a record log), and the command line with a copy button. The command line is
  written as a shell would read it back: an argument with a space, a quote,
  `$` or another shell character is quoted, and an empty one is `''`. It
  wraps between arguments; an argument breaks only when it is longer than a
  whole line. A value the server hid is shown as `…`, and the copy button
  copies exactly what is shown, `…` included. When there is one, a muted line
  under the block says "Values shown as … are hidden." and the button is
  labelled "Copy command line (hidden values stay as …)", so nobody pastes it
  expecting a command that runs as it did. A server started from Python says
  "Started from Python".
- **Model roles.** The header says how many ("6 roles"). A table with a row
  for each role: Role, Model, Overrides. Overrides is how many generate
  settings the role sets itself, or "none". A role that sets some has a
  chevron, and its row opens in place to show them by key, as an endpoint's
  row does; a role that sets none has no chevron and doesn't open. Under the
  table, once, "Default generate settings": the `generate_config` settings by
  key. Both lists are
  written the same way. Timeouts are in units, as in
  the Settings card; `extra_headers` is the header names; a setting the server
  withholds says "set (hidden)". `adaptive_connections` is shown as sent: a
  number, true or false, or every field of its object as "name value" pairs,
  none dropped, with `cooldown_seconds` written as a time and labelled
  `cooldown` ("min 1, max 64, start 8, cooldown 30s, decrease_factor 0.5,
  scale_up_percent 0.2"). No
  roles or no settings each say "none". For a host other than the server's
  own the card says "Not available for this host" and nothing else.
- **Endpoints.** The header says how many ("12 endpoints"). A table with a
  row for each endpoint: Endpoint, URL as written (`${NAME}` unreplaced), Timeout
  in units, Retries, and Headers as a count. A URL longer than its column is
  cut short. A row opens in place, from its button (`aria-expanded`) or a
  click anywhere on it, and shows the URL in full, Methods, Idempotent (yes /
  no) and Header names ("none" without any). An open row is tinted with a
  thin band down its left edge, over both the row and what it opened. Any
  number of rows can be open. With no endpoints the card says "none".

Never shown, because the server never sends it: a header's value (an
endpoint's or one in `extra_headers`), a withheld setting's value, an
environment variable's value, or what any file holds. Of a model role the
server sends its model and the generate settings it overrides, which the
role's row shows, and nothing else of the role's config.

**An older server.** The schema makes every field of the answer required,
and the app ships inside the server it talks to. An answer missing the other
cards' fields is therefore the wrong shape: the Settings card shows its
usual "Couldn't load the settings" error, rather than half a page.

## Narrow screens

As the spec says, the table keeps a minimum width (560px) and scrolls
sideways inside its card; the page itself never scrolls sideways. As the
Overview's tables do, where it is wider than its card the scrolling box is a
keyboard stop named "Settings table", scrolled with the arrow keys; where it
fits, it is no stop. The card
header wraps the control under the title when it has to. The body's 450px
minimum, inherited from Scout's scaffold, is gone, and so is the theme's 400px
minimum for a body in dark (see the shell), so down to 320px nothing on the
page scrolls sideways in either theme. A setting's name wraps after an
underscore or a dot; only a piece between them too long for the column
breaks anywhere. The Source column keeps "command
line" on one line at every width. In the other cards, long values (a URL in an
opened row, a path, the command line) wrap anywhere rather than widen the
card. Under 768px the Endpoints table drops its Retries and Headers columns; an
opened row still has the header names. Below 480px the label column narrows.
