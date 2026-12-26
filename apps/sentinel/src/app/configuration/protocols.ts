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

/**
 * The names a link's protocol may have in the tree. A sentinel given as one
 * protocol leaves that protocol out of the names under it, and one given as
 * a list or a mapping of one protocol keeps it in. The tree doesn't say
 * which, so under a single top protocol a name is tried with and without it.
 */
export const linkedNames = (
  linked: string | null,
  nodes: SentinelNodeInfo[]
): readonly string[] => {
  if (linked === null) return [];
  const top = hasRoot(nodes) ? nodes[0]?.name : undefined;
  const lead = `${top}/`;
  return top !== undefined && linked.startsWith(lead)
    ? [linked, linked.slice(lead.length)]
    : [linked];
};

/** The name the server gives a node under a parent of the given name. */
export const childName = (parent: string | null, name: string): string =>
  parent === null ? name : `${parent}/${name}`;
