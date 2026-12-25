# One call

The page that says, of one call that ended, whose it was and why it was
judged as it was: the Calls page's row for it and the Decisions page's rows
for it, in one place. It implements "One call" in inspect_sentinel's
`design/health-ui.md`, and reads `GET /api/call?number=7` (`CallResponse`),
polled like the Overview's tables. Its route is `#/calls/7`.

The number is the one the Calls page keys its rows by: a plain count of the
calls that ended, never used twice while the server runs. The address holds
nothing else. A restart is told apart as `sessions.md` says.

It is opened from a call's row anywhere one is listed: the Calls page, an
agent's session, a sample, and a Decisions row whose call the server holds.

## What it shows

A title block, over a list that fills the rest of the window.

**Where it is.** The trail in the top bar says how the page was reached
(see "The trail" in `shell.md`): under its session, and its sample for an
eval's call ("Sentinel › Sessions › weather_report › Sample 4 › Call"),
when opened from there or at an address opened afresh; under Calls or
Decisions when opened from that list; and under Calls where the server no
longer holds its session, or the call was nobody's. The page has no
way-back link of its own.

**The title block** is one row (see "The title block" in `shell.md`).

| Part | Shows | From |
|---|---|---|
| Name | "Call" and the id the record log names the call by, where the server sent one | `call_id` |
| Beneath it | "Eval call" or "Agent call" ("Call" where it was nobody's), then "of" and whose it was: an eval's task ("task not shown" where the server left it out) and "4 · epoch 1" ("id not shown", with why in a hover tip), or an agent's name as the Sessions page writes it. The session and the sample each link to their page where the server held them as the call ended | `named_by`, `task`, `session`, `sample_id`, `epoch`, `session_number`, `sample_number` |
| | "· attempt 2", for a sample's call; "· ended" and the day and time to the second | `attempt`, `ended` |
| Outcome, at the right | `proceed`, `reject`, `terminate` or "not judged", with why beside it in the server's word where it wasn't judged: "not judged · busy" | `outcome`, `reason` |
| Counted as | What the Calls chart counts the call as, with its mark, only where that says more than the outcome does: a call that went on with a tool call rejected is "proceed", counted as "reject". A rejected call counted as a reject, and one not judged counted as an error, don't repeat it | `mark` |
| Judging time | The sentinel's judging time for the whole call; a dash where it judged nothing | `judging_time` |

The last step the sentinel began is not in the title block: it is the last
row of the steps below.

**The steps.** Each step of the call the sentinel judged, in the order it
judged them, those that went on as well as the one that stopped the call.

| Column | Shows | From |
|---|---|---|
| Step | Its place in the list, from 1 | the order sent |
| Stage | The step's stage | `stage` |
| Decision | `proceed` or `modify`; `reject` or `terminate` with the Calls chart's mark, in bold; "no decision" where the sentinel judged the step and no protocol decided; "not judged" where it began the step and the call ended first | `judged`, `action` |
| Decided by | The protocol that first returned the decision, as the Decisions page names it; a dash where none did | `decided_by` |
| Monitors | Each monitor that reported on the step with its score, as the Decisions page writes them | `monitors` |
| Judging time | How long the sentinel took to judge the step | `judging_time` |

Steps the sentinel began and didn't judge come after those it judged: the
server knows that it began them, not when among the others.

A step's row opens nothing. The list sorts and filters as every list does;
Stage and Decision offer their values to pick from.

**How many.** The server keeps the first 32 steps of a call and the first
20 monitors of a step. Where the sentinel began more steps than are listed,
the footer reads "First 32 of 40 steps"; otherwise "5 steps".

The page shows what was decided and never what was said. The server sends no
message, tool call or its id, name or arguments, no explanation or monitor
reasoning, no exception, model name or run id; a monitor's and a protocol's
names are the ones the operator configured. What was said is in the record
log, found by the call's id.

## States

| State | Shows |
|---|---|
| Before the first answer | "Loading…" alone |
| A call the sentinel began no step of (refused as busy, say) | The title block, and "The sentinel began no step of this call." |
| The server holds no call of the number, has started again since the number was read, or the address holds no number | "This call is no longer available", with the trail reading "Sentinel › Calls › Call": a page, not an error |
| The first answer failed, or was not the shape expected | "The call could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The server holds the latest 500 calls, so a link to an older one leads to
the not-held page.

The title block and the not-held page are `list/Detail.tsx`, shared with a
session's and a sample's pages; the monitors' cell is
`decisions/Monitors.tsx`, shared with the Decisions page.
