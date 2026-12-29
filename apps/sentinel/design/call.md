# One call

The page that says, of one call that ended, whose it was and why it was
judged as it was: the Calls page's row for it and each of its steps, in one
place. It implements "One call" in inspect_sentinel's
`design/health-ui.md`, and reads `GET /api/call?number=7` (`CallResponse`),
polled like the Overview's tables, and `GET /api/decisions` for the stages
the sentinel checks. Its route is `#/calls/7`.

The number is the one the Calls page keys its rows by: a plain count of the
calls that ended, never used twice while the server runs. The address holds
nothing else. A restart is told apart as `sessions.md` says.

It is opened from a call's row anywhere one is listed: the Calls page, an
agent's session and a sample.

## What it shows

A title block, over two cards side by side that scroll together: Steps at
the left, about two thirds of the width, and Summary at the right. In a
window under 992px wide they are one column, Steps first. The cards are
the Configuration page's.

**Where it is.** The trail in the top bar says how the page was reached
(see "The trail" in `shell.md`): under its session, and its sample for an
eval's call ("Sentinel › Sessions › weather_report › Sample 4 › Call"),
when opened from there or at an address opened afresh; under Calls when
opened from that list; and under Calls where the server no
longer holds its session, or the call was nobody's. The page has no
way-back link of its own.

**The title block** is one row (see "The title block" in `shell.md`).

| Part | Shows | From |
|---|---|---|
| Name | "Call" and the call's number ("Call 143"). Its hover tip gives the id the record log names the call by, where the server sent one | `number`, `call_id` |
| Beneath it | "Eval call" or "Agent call" ("Call" where it was nobody's), then "of" and whose it was: an eval's task ("task name hidden" where the server left it out) and "4 · epoch 1" ("id hidden", with why in a hover tip), or an agent's name as the Sessions page writes it. The session and the sample each link to their page where the server held them as the call ended | `named_by`, `task`, `session`, `sample_id`, `epoch`, `session_number`, `sample_number` |
| | "· attempt 2", for a sample's call; "· ended" and the day and time to the second | `attempt`, `ended` |
| Outcome, at the right | How the call ended, in the Calls page's words and with the same mark: `proceed`, "check rejected" ("2 checks rejected" where more than one was), `reject`, `terminate`, `refused`, `error` or "not judged", with why beside it in words where it wasn't judged and the server gave a reason: "refused · server busy" | `outcome`, `mark`, `rejected_steps`, `reason` |
| Judging time | The sentinel's judging time for the whole call; a dash where it judged nothing | `judging_time` |

The last step the sentinel started is not in the title block. It is among
the steps below unless the call had more steps than the server kept, so
the Summary card names its stage where nothing else does.

**The Checks card** shows the call's steps under four stages, and its header
says how many it shows. The page calls a step a check, in every label and
sentence: "step" is the server's word for one thing the sentinel judges (a
tool result, the input to the model, the model's reply, or a tool call),
and a reader who doesn't know the server has no way to know that. This
document says step where it means what the server sends.

**The four stages** are always shown, one row each, in the order the
sentinel judges them within one call:

| Stage | What it holds |
|---|---|
| Tool results | The results of the tools the client ran since the previous reply. They arrive in this call's request, so a tool call and its result are never in the same call |
| Model input | The request |
| Model output | The reply |
| Tool calls | Each tool the reply asks for, which hasn't run yet |

A call has a handful of steps at most times, often one, so they are drawn
and not listed in a grid: there is nothing to sort or filter.

At the left of a row are the stage's mark and its name. The mark is a shape for the strongest decision made at the stage (`terminate`,
then `reject`, `modify`, `proceed`), so colour is never the only sign: a
ticked ring for `proceed`, a diamond for `modify`, the Calls chart's reject
circle and terminate square, a plain ring for "no decision", a dashed ring
where no step was judged, and a pale ring for a stage with no step that
counts. A stage with more than one step has their count beside its name. In
a window under 768px wide the name sits over the steps.

At the right are the stage's steps, each a block, all at one level. Where a
stage has several they are numbered from 1.

| Part of a block | Shows | From |
|---|---|---|
| Number | The step's place among its stage's, where the stage has several | the order sent |
| Decision | `proceed`, `modify`, `reject` or `terminate`, the sentinel's own names for its decisions, in its colour; "no decision" where the sentinel judged the step and no protocol decided; "not judged" where it started the step and the call ended first. | `judged`, `action` |
| Protocol | "protocol" and the name of the protocol whose decision the sentinel used, as the Calls list names it; a link that opens the Configuration page with that protocol marked in the sentinel tree; left out where the server names none | `decided_by` |
| Judging time | A bar sized against the longest judging time of any step of the call, and the time. A call with one judged step has nothing to compare by, so it shows the time alone | `judging_time` |
| Monitor scores | Each monitor that reported: its name, a bar from 0 to 1, and its score to two places. A score outside 0 to 1 has a full or an empty bar and its own number; one that is no number has a dash and no bar. Left out where no monitor reported | `monitors` |

A step the sentinel started and didn't judge is a block with a dashed border
under its stage, after the stage's judged steps.

**A stage with no steps** has one sentence in place of its blocks. The page
says only what the answers prove. Until `/api/decisions` has answered, the
page can't tell a stage the sentinel doesn't check from an empty one, so
every empty stage reads "No checks here."; after that, the first of these
that holds:

| When | Sentence |
|---|---|
| The sentinel's configuration checks nothing at the stage (`/api/decisions` has no row for it) | "The sentinel isn't set up to check this stage." |
| The sentinel started more steps than are shown, and no step of a later stage is shown | "This page shows only this call's first 128 checks, and none of them is at this stage." |
| The call ended as a `terminate` at an earlier stage (`stopped_at`) | "The sentinel stopped the run before it judged the reply." ("the request", "any tool call") |
| The call wasn't judged, and the last step started was of an earlier stage (`stage`) | "Judging timed out before the sentinel judged the reply." for `judging_timeout`; otherwise "The call ended before the sentinel judged the reply." |
| Tool results, where the call was judged or a later stage has a step | "The sentinel found no new tool results to judge in this request." A result is judged once, in the first request that carries it, so "new". The sentence says what the sentinel found, not what the request held: the server skips a result it can't match to its tool call |
| Tool calls, where the call's outcome is `proceed` | "This reply asked for no tools." |
| Anything else | "No checks here." |

A stage the sentinel isn't set up to check is drawn set back, so the stages
it does check stand out: its name is grey and not bold, its mark is a
dotted ring, and its sentence is in italics.

**How many.** The server keeps the first 128 steps of a call and the first
20 monitors of a step. The Checks card's header says how many steps are
shown: "5 checks", or "First 128 of 140 checks" where the sentinel started more.
A call with no steps has no count, and the card says why in a sentence.

**The Summary card** says what is known of the call in rows of a label and
a value. A row with nothing to say is left out.

For a call that failed (`failure`), the card starts with a note in red, over
the rows. It says that the server refused the call, or that the sentinel
failed while judging it, at its request or its reply (`request_passed`),
why, and whether the model was called. The note says what the server told
the proxy to do, in plain words; the server can't see what the proxy then
did. A LiteLLM guardrail set to `fail_open` sends on a request the server
refused, and a reply released early has already reached the client in part.

- A request the server couldn't read: "The server refused this call because
  it couldn't read the request: system prompt content of a kind the server
  doesn't read (image). The model was not called."
- A reply it couldn't read: "The server refused this call because it couldn't
  read the reply: the reply's stream ended early. The model was called, but
  its reply was held back."
- An error the sentinel raised: "The sentinel raised an error while judging
  this call's request. The model was not called." ("this call's reply"
  where the request had passed.)
- Judging that ran out of time: "The sentinel didn't finish judging this
  call's reply in time. The model was called, but its reply was held back."
  ("this call's request" where the request hadn't passed.)
- Any other failure names where the call was refused and gives the reason:
  "The server refused this call at its request: the server was already
  judging as many calls as it takes at once. The model was not called."

A reply to a request the server doesn't hold (`unknown_request`) gets the
first sentence only: the server can't say what became of a request it never
saw.

| `reason` | The note's first sentence |
|---|---|
| `unreadable` | "The server refused this call because it couldn't read the request" ("the reply"), then, where the server says, a colon and what couldn't be read, in the Calls list's words for its `unreadable_code` and `unreadable_detail` |
| `unregistered` | "The server refused this call at its request: the request isn't from a sample registered here." |
| `busy` | "The server refused this call at its request: the server was already judging as many calls as it takes at once." |
| `error` | "The sentinel raised an error while judging this call's request." ("reply") |
| `judging_timeout` | "The sentinel didn't finish judging this call's reply in time." ("request") |
| `other` | "The server refused this call at its request: the server gave no reason." |

Each says "request" or "reply" by where the call failed.

| Row | Shows | From |
|---|---|---|
| Session | An agent's session by name, a link to its page | `session`, `session_number` |
| Task, Sample, Epoch, Attempt | For an eval's call: its task (a link to the session), the sample's id (a link to the sample), and the epoch and attempt | `task`, `sample_id`, `sample_number`, `epoch`, `attempt` |
| Call id | The id the record log names the call by; left out where the server sent none | `call_id` |
| Ended | The day and time to the second | `ended` |
| Outcome | As the title block says it, with the same mark | `outcome`, `mark`, `rejected_steps` |
| Reason | Why a call wasn't judged, as the Calls list shows it: for a call the server couldn't read, what it couldn't read. In red for a call that failed | `reason`, `unreadable_code`, `unreadable_detail`, `failure` |
| Stopped at, or Rejected at | The stage of the step where the sentinel stopped the run ("Stopped at", for a `terminate`), or, for a call that went on, of the first step rejected ("Rejected at"); left out for a `terminate` that no step of the call made | `stopped_at`, `outcome` |
| Last stage | The stage of the last step the sentinel started, where the call has no "Stopped at" or "Rejected at". It can be a stage past the steps the server kept | `stage` |
| Protocol | The protocol that decided that step, a link to it on the Configuration page | `decided_by` |
| Checks | The steps counted by decision, in the sentinel's names: "3 proceed · 1 reject". A step that wasn't judged is counted as "not judged" and a step of a replaced reply as "replaced", and as nothing else | `steps` |
| Highest monitor scores | Each monitor's highest score at any step of the call that wasn't replaced: its name, a bar from 0 to 1 and the score, highest first | `steps[].monitors` |

The server keeps a call's first 128 steps and a step's first 20 monitors.
The limit is on what the server remembers for this page, so that its
memory stays small however long a call is. It is not a limit on judging:
the sentinel judges every step. Where the call had more steps, the card
says so under its rows ("This page shows only the first 128 of this call's
140 checks. The sentinel still made the other 12, but the counts and scores
here leave them out."), since Steps and Highest monitor scores count only
what was kept. The server doesn't say how many monitors a step ran, so where
a step has 20 the card says what it can: "A check shows at most 20 monitor
results, so a check here may have had more."

The judging time is in the title block alone.

**A reply that was replaced.** Where the model's reply was judged and then
replaced by a later one, the steps of the first reply stay on the page,
faded and marked "A later reply replaced this one". They don't count toward the call's
outcome, the Calls list doesn't count them among its rejected steps (its
Top score does take their scores in), and a stage's mark leaves them out. They stay under their stage, before the steps of the reply that
replaced them (`replaced`).

The page shows what was decided and never what was said. The server sends no
message, tool call or its id, name or arguments, no explanation or monitor
reasoning, no exception, model name or run id; a monitor's and a protocol's
names are the ones the operator configured. What was said is in the record
log, found by the call's id.

## States

| State | Shows |
|---|---|
| Before the first answer | "Loading…" alone |
| A call with no steps (refused as busy, say) | The title block, and "This call has no checks." |
| A call that ended as a terminate with no step, because its run ended | For an eval's call, "The attempt or sample ended before the sentinel made any check on this call."; for an agent's, "The sentinel stopped the run before it made any check on this call." A call ends this way when its run ended before the call arrived, or while it waited for the model with no step yet checked: an agent's run the sentinel ended at another call, or a sample that the eval ended or a sentinel ended at another request. The response doesn't say which of the two, or which other call, so the page says only what holds in both and links none |
| The server holds no call of the number, has started again since the page was opened, or the address holds no number | "This call is no longer available", with the trail reading "Sentinel › Calls › Call": a page, not an error |
| The first answer failed, or was not the shape expected | "Couldn't load the call." |
| An update failed | The last steps, dimmed, and the note "These checks may be out of date: the last update failed." |

The server holds the latest 500 calls, so a link to an older one leads to
the not-held page.

The title block and the not-held page are `list/Detail.tsx`, shared with a
session's and a sample's pages. The Checks card is `calls/CallPath.tsx`, and
`calls/steps.ts` puts the steps under their stages and words a stage with
none.
