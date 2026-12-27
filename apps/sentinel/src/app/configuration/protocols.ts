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

// Every protocol the server calls by the name.
const named = (
  wanted: string,
  nodes: SentinelNodeInfo[],
  own: (name: string) => string,
  under: (name: string) => string | null
): SentinelNodeInfo[] =>
  nodes.flatMap((node) => {
    const parent = under(node.name);
    const below = (name: string) => childName(parent, name);
    return [
      ...(node.kind === "protocol" && own(node.name) === wanted ? [node] : []),
      ...node.children.flatMap((group) =>
        named(wanted, group.nodes, below, below)
      ),
    ];
  });

/**
 * The one protocol a link names, or null where the tree has none of the
 * name or more than one. A sentinel given as one protocol leaves that
 * protocol out of the names under it, and one given as a list or a mapping
 * of one protocol keeps it in. The tree doesn't say which, so the name is
 * looked for both ways, and a name that two protocols answer to marks
 * neither.
 */
export const linkedNode = (
  linked: string | null,
  nodes: SentinelNodeInfo[]
): SentinelNodeInfo | null => {
  if (linked === null) return null;
  const root = hasRoot(nodes);
  const find = (wanted: string): SentinelNodeInfo[] =>
    named(
      wanted,
      nodes,
      (name) => name,
      (name) => (root ? null : name)
    );
  const top = root ? nodes[0]?.name : undefined;
  const lead = `${top}/`;
  const found = new Set([
    ...find(linked),
    ...(top !== undefined && linked.startsWith(lead)
      ? find(linked.slice(lead.length))
      : []),
  ]);
  const [only] = found;
  return found.size === 1 && only !== undefined ? only : null;
};
