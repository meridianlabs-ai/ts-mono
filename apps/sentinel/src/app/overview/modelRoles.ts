import type { UiModelRoleUse } from "../../types/api-types";

import { formatCount, plural } from "./calls";

// One decimal at most, and three figures: 88K, 41.2M, 123K. A value that
// rounds up to the next unit reads in it ("1M", not "1000K").
const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
  maximumSignificantDigits: 3,
  roundingPriority: "lessPrecision",
});

/** A count of tokens, abbreviated: "88K", "41.2M"; exact below a thousand. */
export const formatTokens = (count: number): string => COMPACT.format(count);

/** The exact count, for a title. */
export const tokensTitle = (count: number, kind: "input" | "output"): string =>
  plural(count, `${kind} token`);

const list = (names: string[]): string =>
  names.length <= 1
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

/** For each role, the other roles that share its pool, in the server's order. */
export const poolMates = (roles: UiModelRoleUse[]): Map<string, string[]> =>
  new Map(
    roles.map(({ role, pool }) => [
      role,
      roles
        .filter((other) => other.pool === pool && other.role !== role)
        .map((other) => other.role),
    ])
  );

export const sharedText = (mates: string[]): string =>
  `shared with ${list(mates)}`;

export const sharedTitle = (role: string, mates: string[]): string =>
  `${list([role, ...mates])} use one connection pool, with one limit: these figures are the pool's, counting the calls in flight of each.`;

/**
 * Where a role's connections stand: against a fixed limit, which they can
 * pass, as calls waiting for a connection count; under a limit that adapts,
 * whose value now isn't known; or with no limit known.
 */
export type Connections =
  | { kind: "fixed"; inFlight: number; limit: number; state: LimitState }
  | { kind: "adaptive"; inFlight: number; upTo: number }
  | { kind: "unknown"; inFlight: number };

export type LimitState = "under" | "at" | "over";

export const connectionsOf = (role: UiModelRoleUse): Connections => {
  const inFlight = role.connections;
  if (role.max_connections !== null) {
    const limit = role.max_connections;
    const state =
      inFlight > limit ? "over" : inFlight === limit ? "at" : "under";
    return { kind: "fixed", inFlight, limit, state };
  }
  if (role.adaptive_max_connections !== null) {
    return { kind: "adaptive", inFlight, upTo: role.adaptive_max_connections };
  }
  return { kind: "unknown", inFlight };
};

const callsInFlight = (count: number): string =>
  `${plural(count, "call")} in flight`;

/** What the figures mean, for the cell's title and the meter's text. */
export const connectionsText = (connections: Connections): string => {
  const calls = callsInFlight(connections.inFlight);
  switch (connections.kind) {
    case "fixed": {
      const limit = formatCount(connections.limit);
      if (connections.state === "over") {
        return `${calls}, over the limit of ${limit} connections: the rest wait for one`;
      }
      return `${calls}, against a limit of ${limit} connections${connections.state === "at" ? ", at the limit" : ""}`;
    }
    case "adaptive":
      return `${calls}; the limit adapts, up to ${formatCount(connections.upTo)} connections, and its value now isn't known`;
    case "unknown":
      return `${calls}; the limit on connections isn't known`;
  }
};
