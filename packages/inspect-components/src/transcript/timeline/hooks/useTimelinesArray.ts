/**
 * Builds the array of Timeline objects from events and optional server timelines.
 *
 * Extracted to avoid duplicating the buildTimeline + convertServerTimeline
 * memoization in every call site that needs the timelines array before
 * `useTranscriptTimeline` builds it internally.
 */

import { useMemo } from "react";

import type {
  Event,
  Timeline as ServerTimeline,
} from "@tsmono/inspect-common/types";
import { expectDefined } from "@tsmono/util";

import type { Timeline } from "../core";
import {
  buildTimeline,
  convertServerTimeline,
  filterEmptyBranches,
  TimelineEvent,
  TimelineSpan,
  wrapUtilityRequests,
} from "../core";

// =============================================================================
// Orphaned-event helpers
// =============================================================================

/** Minimal span info extracted from span_begin events. */
interface SpanInfo {
  id: string;
  name: string;
  type?: string | null;
  parentId?: string | null;
  beginEvent: Event;
  endEvent?: Event;
}

/**
 * Collect all event UUIDs and span IDs referenced within a timeline's tree.
 */
function collectReferencedIds(
  items: (TimelineEvent | TimelineSpan)[],
  uuids: Set<string>,
  spanIds: Set<string>
): void {
  for (const item of items) {
    if (item.type === "event") {
      const uuid = (item.event as { uuid?: string | null }).uuid;
      if (uuid) uuids.add(uuid);
    } else {
      spanIds.add(item.id);
      collectReferencedIds(item.content, uuids, spanIds);
      collectReferencedIds(item.branches, uuids, spanIds);
    }
  }
}

/**
 * Build a lookup of span_begin events and collect span_end events.
 */
function buildSpanLookup(events: Event[]): Map<string, SpanInfo> {
  const spans = new Map<string, SpanInfo>();
  // First pass: register all span_begin events
  for (const event of events) {
    if (event.event === "span_begin") {
      spans.set(event.id, {
        id: event.id,
        name: event.name,
        type: event.type,
        parentId: event.parent_id,
        beginEvent: event,
      });
    }
  }
  // Second pass: attach span_end events
  for (const event of events) {
    if (event.event === "span_end") {
      const span = spans.get(event.id);
      if (span) {
        span.endEvent = event;
      }
    }
  }
  return spans;
}

/**
 * Build orphan content items, preserving the minimal span tree needed to
 * house orphaned events.
 *
 * Walks the orphaned events, groups them by their direct parent span, and
 * recursively builds only the ancestor spans that contain at least one orphan.
 * Spans that are already represented in a server timeline are not recreated —
 * their orphaned children are promoted to root.
 */
function buildOrphanContent(
  orphanEvents: Event[],
  spanLookup: Map<string, SpanInfo>,
  referencedSpanIds: Set<string>
): (TimelineEvent | TimelineSpan)[] {
  // Group orphan events by their direct parent span (or null for root-level)
  const bySpan = new Map<string | null, Event[]>();
  for (const event of orphanEvents) {
    const spanId = (event as { span_id?: string | null }).span_id ?? null;
    // If the span is already in a timeline, treat this event as root-level
    const effectiveSpanId =
      spanId && !referencedSpanIds.has(spanId) && spanLookup.has(spanId)
        ? spanId
        : null;
    let group = bySpan.get(effectiveSpanId);
    if (!group) {
      group = [];
      bySpan.set(effectiveSpanId, group);
    }
    group.push(event);
  }

  // Collect the set of span IDs that directly contain orphans
  const neededSpanIds = new Set<string>();
  for (const spanId of bySpan.keys()) {
    if (spanId !== null) {
      neededSpanIds.add(spanId);
    }
  }

  // Cache completed ancestor paths so shared ancestry is traversed only once.
  const spanDepths = new Map<string, number>();
  const cycleRoots = new Set<string>();
  for (const spanId of neededSpanIds) {
    const path: string[] = [];
    const visiting = new Set<string>();
    let current = spanLookup.get(spanId);
    while (
      current &&
      !referencedSpanIds.has(current.id) &&
      !spanDepths.has(current.id)
    ) {
      visiting.add(current.id);
      path.push(current.id);
      const parent = current.parentId
        ? spanLookup.get(current.parentId)
        : undefined;
      if (parent && visiting.has(parent.id)) {
        // Promote every ring member, not just the closing one, so a ring adds
        // no nesting; members without orphans of their own are then skipped.
        const ring = path.slice(path.indexOf(parent.id));
        for (const id of ring) cycleRoots.add(id);
        console.warn(
          `Invalid transcript: cyclic span parent chain of ${ring.length} spans at "${parent.id}"; promoting them to root.`
        );
        current = undefined;
        break;
      }
      current = parent;
    }

    const base = current ? (spanDepths.get(current.id) ?? -1) : -1;
    path.forEach((id, i) => spanDepths.set(id, base + path.length - i));
  }

  // Build the span tree bottom-up: each needed span goes under its direct
  // parent when that parent is also rebuilt, otherwise at root.
  const spanChildren = new Map<
    string | null,
    (TimelineEvent | TimelineSpan)[]
  >();

  // Add orphan events to their parent span (or root)
  for (const [spanId, events] of bySpan) {
    const items = events.map((e) => new TimelineEvent(e));
    let group = spanChildren.get(spanId);
    if (!group) {
      group = [];
      spanChildren.set(spanId, group);
    }
    group.push(...items);
  }

  // Every needed span was walked, so each sorted id has a depth.
  const depthOf = (id: string) =>
    expectDefined(spanDepths.get(id), "a span depth");
  // Leaves first. Ties list spans holding orphans before walked ancestors so
  // spans that start together keep a stable lane order.
  const sortedSpanIds = [
    ...new Set([...neededSpanIds, ...spanDepths.keys()]),
  ].sort((a, b) => depthOf(b) - depthOf(a));

  for (const spanId of sortedSpanIds) {
    const info = expectDefined(spanLookup.get(spanId), "a walked span");
    const children = spanChildren.get(spanId) ?? [];

    // Sort children by start time
    children.sort((a, b) => a.startTime().getTime() - b.startTime().getTime());

    if (children.length === 0) continue;

    const span = new TimelineSpan({
      id: info.id,
      name: info.name,
      spanType: info.type ?? null,
      content: children,
      utility: false,
    });

    // Every unrepresented ancestor is included, so only the direct parent
    // can contain this span. Referenced or missing parents promote it to root.
    const parentId =
      !cycleRoots.has(spanId) && info.parentId && spanDepths.has(info.parentId)
        ? info.parentId
        : null;

    let parentGroup = spanChildren.get(parentId);
    if (!parentGroup) {
      parentGroup = [];
      spanChildren.set(parentId, parentGroup);
    }
    parentGroup.push(span);
  }

  // Root-level items
  const rootItems = spanChildren.get(null) ?? [];
  rootItems.sort((a, b) => a.startTime().getTime() - b.startTime().getTime());
  return rootItems;
}

/**
 * Keep orphaned events visible without distorting server-authored timelines.
 *
 * When server-provided timelines don't reference every event (e.g. scorer
 * events), a single timeline receives the orphan set in chronological order.
 * With multiple timelines, the full built timeline is appended as an Overall
 * view so no authored timeline receives another timeline's events.
 */
function attachOrphanedEvents(
  timelines: Timeline[],
  events: Event[],
  builtTimeline: Timeline
): Timeline[] {
  if (timelines.length === 0 || events.length === 0) return timelines;

  // Collect all UUIDs and span IDs already referenced across every timeline
  const referencedUuids = new Set<string>();
  const referencedSpanIds = new Set<string>();
  for (const tl of timelines) {
    collectReferencedIds(tl.root.content, referencedUuids, referencedSpanIds);
    collectReferencedIds(tl.root.branches, referencedUuids, referencedSpanIds);
    referencedSpanIds.add(tl.root.id);
  }

  // Find orphaned events: have a UUID, not referenced, not span bookkeeping
  const orphanEvents: Event[] = [];
  for (const event of events) {
    if (event.event === "span_begin" || event.event === "span_end") continue;
    const uuid = (event as { uuid?: string | null }).uuid;
    if (uuid && !referencedUuids.has(uuid)) {
      orphanEvents.push(event);
    }
  }

  if (orphanEvents.length === 0) return timelines;

  if (timelines.length > 1) {
    return [
      ...timelines,
      {
        name: "Overall",
        description: "Full sample transcript",
        root: builtTimeline.root,
      },
    ];
  }

  // Build span lookup for parent-chain resolution
  const spanLookup = buildSpanLookup(events);

  // Build orphan content with minimal span structure
  const orphanContent = buildOrphanContent(
    orphanEvents,
    spanLookup,
    referencedSpanIds
  );

  if (orphanContent.length === 0) return timelines;

  // Merge into the first timeline whose root isn't a branch tree (orphans
  // have no natural position in a branch tree), falling back to the first.
  const hostIndex = Math.max(
    0,
    timelines.findIndex((tl) => tl.root.branches.length === 0)
  );
  // attachOrphanedEvents returned early when there were no timelines.
  const host = expectDefined(timelines[hostIndex], "a host timeline");
  const mergedContent = [...host.root.content, ...orphanContent];
  mergedContent.sort(
    (a, b) => a.startTime().getTime() - b.startTime().getTime()
  );

  const newRoot = new TimelineSpan({
    id: host.root.id,
    name: host.root.name,
    spanType: host.root.spanType,
    content: mergedContent,
    branches: host.root.branches,
    branchedFrom: host.root.branchedFrom,
    description: host.root.description,
    utility: host.root.utility,
    agentResult: host.root.agentResult,
    outline: host.root.outline,
  });

  return timelines.map((tl, i) =>
    i === hostIndex
      ? { name: host.name, description: host.description, root: newRoot }
      : tl
  );
}

// =============================================================================
// Hook
// =============================================================================

export interface UseTimelinesArrayOptions {
  /** Show branches whose content is only structural events. Default: false. */
  showEmptyBranches?: boolean;
}

export function useTimelinesArray(
  events: Event[],
  serverTimelines?: ServerTimeline[],
  options?: UseTimelinesArrayOptions
): Timeline[] {
  const showEmptyBranches = options?.showEmptyBranches ?? false;

  const builtTimeline = useMemo(() => buildTimeline(events), [events]);
  const convertedTimelines = useMemo(
    () =>
      serverTimelines && serverTimelines.length > 0
        ? serverTimelines.map((tl) => convertServerTimeline(tl, events))
        : null,
    [serverTimelines, events]
  );
  const withOrphans = useMemo(
    () =>
      convertedTimelines
        ? attachOrphanedEvents(convertedTimelines, events, builtTimeline)
        : null,
    [convertedTimelines, events, builtTimeline]
  );
  const resolved = useMemo(
    () => (withOrphans ?? [builtTimeline]).map(wrapUtilityRequests),
    [withOrphans, builtTimeline]
  );
  return useMemo(
    () => (showEmptyBranches ? resolved : resolved.map(filterEmptyBranches)),
    [resolved, showEmptyBranches]
  );
}
