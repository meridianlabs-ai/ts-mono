/** Where a route's page is, for the header's trail. */
export type Place =
  /** A tab's own page, by the tab's path. */
  | { tab: string }
  /** The page of one session, sample or call, by the number in its address. */
  | { one: "session" | "sample" | "call" }
  /** The page of one task. */
  | { one: "task" };

/** What a route says of its page, for the shell to lay it out by. */
export interface PageHandle {
  /** The page shows the notice band. */
  notice?: boolean;
  /** The page is a list that fills the content area, edge to edge. */
  fill?: boolean;
  /** What the page is called, said to a screen reader on arriving at it. */
  name?: string;
  /** Where the page is, for the header's trail and the tab it marks. */
  place?: Place;
}

const placeOf = (place: unknown): Place | undefined => {
  if (typeof place !== "object" || place === null) return undefined;
  if ("tab" in place && typeof place.tab === "string") {
    return { tab: place.tab };
  }
  if (
    "one" in place &&
    (place.one === "session" ||
      place.one === "sample" ||
      place.one === "call" ||
      place.one === "task")
  ) {
    return { one: place.one };
  }
  return undefined;
};

/**
 * What a route's handle says of its page. A route's handle is typed as
 * unknown by the router, so each field is taken only where it is what it
 * should be; a route with no handle says nothing.
 */
export const pageHandleOf = (handle: unknown): PageHandle => {
  if (typeof handle !== "object" || handle === null) return {};
  return {
    notice: "notice" in handle && handle.notice === true,
    fill: "fill" in handle && handle.fill === true,
    name:
      "name" in handle && typeof handle.name === "string"
        ? handle.name
        : undefined,
    place: "place" in handle ? placeOf(handle.place) : undefined,
  };
};
