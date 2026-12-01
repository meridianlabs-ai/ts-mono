# Remaining effect debt — apps/inspect

`tsmono/no-raw-use-effect` blocks new raw effects, but the existing ones were
baselined with a generic suppression. The effects below are known to be the
wrong tool, measured against
[You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect).
Each entry names the file and the effect's purpose (line numbers drift), the
problem, and the intended fix. Delete an entry when its fix lands.

The original 2026-08 audit, including the items already fixed, is in git
history for this file.

## State mirrors

- `app/samples/transcript/TranscriptPanel.tsx`: `useMirrorToStore` writes the
  `initialEventId` prop into `selectedOutlineId`, and scroll tracking writes the
  same field. Whichever lands last wins, so a fresh `?event=` load can end on
  the tracker's row instead of the linked one. Fix: track the last-applied id
  during render and let it outrank the tracker until the next scroll.

## Derived or reset state written from effects

- `app/samples/list/useSamplesView.ts`: newly seen columns are seeded into the
  store after render, so the first frame is unseeded. Fix: merge at render;
  persist only through user-action writers.
- `app/samples-panel/SamplesPanel.tsx`: compares `samplesPath` with the stored
  `previousSamplesPath` to clear `displayedSamples`. Fix: record the path
  alongside the samples in `setDisplayedSamples`, have consumers ignore a
  mismatched scope, and delete `previousSamplesPath`.
- `app/routing/loaders/SampleLoadController.tsx`: watches selection identity
  to drop per-sample UI bags, collapsed events, evidence and timeline
  selection. The route owns the selection, so no store action sees the change.
  Fix: key that state by sample identity, as `useMessageVisibility` keys its
  dismissals by log file, and delete the controller.

## Data flow

- `app/shared/samples-grid/SamplesGrid.tsx`: `onDisplayedRowsChange(items)`
  pushes shaped rows up to `SamplesPanel` and into zustand. Fix: lift the
  query/filter/sort shaping to the owner.
- `log_data/log.ts` `useLogHeader`: fires the engine's `fetchLog` per mount
  alongside React Query, with no un-demand on unmount. Fix: fold demand into
  the query layer so React Query owns dedupe and lifecycle.
- `app/routing/loaders/LogLoadController.tsx`: "log settled" logic is driven
  by a `details_settled_seq` counter and a `demand` split. Fix: a completion
  callback or promise from the active `fetchLog` path that invokes a store
  action; delete the seq/demand plumbing.

## Open decision

- `app/log-list/LogsPanel.tsx` single-log redirect: the redirect renders
  `<Navigate replace>` but is not gated on the listing having settled, so a
  stale cache seeded with a single row could redirect. Gating on `sync.loading`
  delays warm-cache redirects by a full `syncLogs` round trip, and
  `useLogListing`'s `useDeferredValue` lets settled flags disagree with
  `logItems` for a frame, so a naive gate doesn't fully close the gap. The risk
  is theoretical so far.
