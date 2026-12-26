import type { SentinelNodeInfo } from "../../types/api-types";

/** The search parameter that names the protocol to show on the page. */
export const PROTOCOL_PARAM = "protocol";

/** The Configuration page, showing one protocol of the sentinel. */
export const protocolPath = (protocol: string): string =>
  `/configuration?${new URLSearchParams({ [PROTOCOL_PARAM]: protocol }).toString()}`;

/**
 * Whether the sentinel is one protocol at the top. The server names that
 * protocol by its own name and leaves it out of the names of those under
 * it; otherwise each top entry's name starts the names under it.
 */
export const hasRoot = (nodes: SentinelNodeInfo[]): boolean =>
  nodes.length === 1 && nodes[0]?.kind === "protocol";

/** The name the server gives a node under a parent of the given name. */
export const childName = (parent: string | null, name: string): string =>
  parent === null ? name : `${parent}/${name}`;
