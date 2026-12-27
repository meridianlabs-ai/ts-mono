import type { SentinelNodeInfo } from "../../types/api-types";

/** The search parameter that names the protocol to show on the page. */
export const PROTOCOL_PARAM = "protocol";

/** The Configuration page, showing one protocol of the sentinel. */
export const protocolPath = (protocol: string): string =>
  `/configuration?${new URLSearchParams({ [PROTOCOL_PARAM]: protocol }).toString()}`;

const below = (nodes: SentinelNodeInfo[]): SentinelNodeInfo[] =>
  nodes.flatMap((node) => [
    node,
    ...node.children.flatMap((group) => below(group.nodes)),
  ]);

/**
 * The one protocol a link names, or null where the tree has none. The
 * server gives each protocol it can name the very name a call's step
 * carries, and gives no two the same one.
 */
export const linkedNode = (
  linked: string | null,
  nodes: SentinelNodeInfo[]
): SentinelNodeInfo | null => {
  if (linked === null) return null;
  const [only, ...others] = below(nodes).filter(
    (node) => node.kind === "protocol" && node.path === linked
  );
  return only !== undefined && others.length === 0 ? only : null;
};
