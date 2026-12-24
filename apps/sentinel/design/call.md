# One call

The page that says, of one call that ended, whose it was and why it was
judged as it was: the Calls page's row for it and the Decisions page's rows
for it, in one place. It implements "One call" in inspect_sentinel's
`design/health-ui.md`, and reads `GET /api/call?number=7` (`CallResponse`),
polled like the Overview's tables. Its route is `#/calls/7`, under the Calls
tab.

The number is the one the Calls page keys its rows by: a plain count of the
calls that ended, never used twice while the server runs. The address holds
nothing else. A restart is told apart as `sessions.md` says.

It is opened from a call's row anywhere one is listed: the Calls page, an
agent's session, a sample, and a Decisions row whose call the server holds.

## What it shows

A header, over a list that fills the rest of the window.

**The header:** "← Calls"; "Call" and the id the record log names the call
by, where the server sent one; then:

| Fact | Shows | From |
|---|---|---|
| Type | `eval` or `agent`; a dash where the call was nobody's | `named_by` |
| Session | An eval's task ("task not shown" where the server left it out), or an agent's name as the Sessions page writes it, linking to the session's page where the server held the session as the call ended. It never repeats the sample, which has the next line | `task`, `session`, `session_number` |
| Sample | An eval's call only: "4 · epoch 1" ("id not shown", with why in a hover tip, where the server left the id out), linking to the sample's page where the server held the sample's row as the call ended | `sample_id`, `epoch`, `sample_number` |
| Attempt | The attempt at the sample the call was made in; left out otherwise | `attempt` |
| Ended | The day and the time to the second | `ended` |
| Last stage | The last step of the call the sentinel began; a dash where it began none | `stage` |
| Outcome | `proceed`, `reject`, `terminate` or "not judged" | `outcome` |
| Reason | Why the call wasn't judged, in the server's word; left out for a judged call | `reason` |
| Counted as | What the Calls chart counts the call as; left out where it marks nothing | `mark` |
| Judging time | The sentinel's judging time for the whole call | `judging_time` |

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
the bar says how many are listed of how many it began.

The page shows what was decided and never what was said. The server sends no
message, tool call or its id, name or arguments, no explanation or monitor
reasoning, no exception, model name or run id; a monitor's and a protocol's
names are the ones the operator configured. What was said is in the record
log, found by the call's id.

## States

| State | Shows |
|---|---|
| Before the first answer | "Loading…" under the way back |
| A call the sentinel began no step of (refused as busy, say) | The header, and "The sentinel began no step of this call." |
| The server holds no call of the number, has started again since the number was read, or the address holds no number | "This call is not held any more", under the way back: a page, not an error |
| The first answer failed, or was not the shape expected | "The call could not be read." |
| An update failed | The last rows, dimmed, and a note for screen readers that they are from before it |

The server holds the latest 500 calls, so a link to an older one leads to
the not-held page.

The header and the not-held page are `list/Detail.tsx`, shared with a
session's and a sample's pages; the monitors' cell is
`decisions/Monitors.tsx`, shared with the Decisions page.
