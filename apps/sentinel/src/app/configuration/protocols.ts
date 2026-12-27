import type { SentinelNodeInfo } from "../../types/api-types";

/** The search parameter that names the protocol to show on the page. */
export const PROTOCOL_PARAM = "protocol";

/** The Configuration page, showing one protocol of the sentinel. */
export const protocolPath = (protocol: string): string =>
  `/configuration?${new URLSearchParams({ [PROTOCOL_PARAM]: protocol }).toString()}`;

// Whether the sentinel is one protocol at the top. The server names that
// protocol by its own name and leaves it out of the names of those under
// it; otherwise each top entry's name starts the names under it.
const hasRoot = (nodes: SentinelNodeInfo[]): boolean =>
  nodes.length === 1 && nodes[0]?.kind === "protocol";

// The name the server gives a node under a parent of the given name.
const childName = (parent: string | null, name: string): string =>
  parent === null ? name : `${parent}/${name}`;

// The first protocol the server calls by the name, looking down the tree in
// the order it is drawn.
const named = (
  wanted: string,
  nodes: SentinelNodeInfo[],
  own: (name: string) => string,
  under: (name: string) => string | null
): SentinelNodeInfo | null => {
  for (const node of nodes) {
    if (node.kind === "protocol" && own(node.name) === wanted) return node;
    const parent = under(node.name);
    for (const group of node.children) {
      const below = (name: string) => childName(parent, name);
      const found = named(wanted, group.nodes, below, below);
      if (found !== null) return found;
    }
  }
  return null;
};

/**
 * The one protocol a link names, or null where the tree has none of the
 * name. A sentinel given as one protocol leaves that protocol out of the
 * names under it, and one given as a list or a mapping of one protocol keeps
 * it in. The tree doesn't say which, so the name is looked for as written
 * first, and without the single top protocol only where that finds nothing.
 */
export const linkedNode = (
  linked: string | null,
  nodes: SentinelNodeInfo[]
): SentinelNodeInfo | null => {
  if (linked === null) return null;
  const root = hasRoot(nodes);
  const find = (wanted: string): SentinelNodeInfo | null =>
    named(
      wanted,
      nodes,
      (name) => name,
      (name) => (root ? null : name)
    );
  const top = root ? nodes[0]?.name : undefined;
  const lead = `${top}/`;
  return (
    find(linked) ??
    (top !== undefined && linked.startsWith(lead)
      ? find(linked.slice(lead.length))
      : null)
  );
};
