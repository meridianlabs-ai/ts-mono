import clsx from "clsx";
import { FC } from "react";
import { useSearchParams } from "react-router";

import type { SentinelNodeInfo } from "../../types/api-types";
import { STAGE_NAME } from "../calls/steps";

import { ConfigCard } from "./ConfigCard";
import { paramText } from "./details";
import styles from "./Details.module.css";
import { childName, hasRoot, linkedNames, PROTOCOL_PARAM } from "./protocols";

export const SentinelCard: FC<{ nodes: SentinelNodeInfo[] }> = ({ nodes }) => {
  const [params] = useSearchParams();
  const shown = linkedNames(params.get(PROTOCOL_PARAM), nodes);
  const root = hasRoot(nodes);
  return (
    <ConfigCard title="Sentinel">
      {nodes.length === 0 ? (
        <p className={styles.message}>none</p>
      ) : (
        <Tree
          nodes={nodes}
          label="Sentinel"
          named={(name) => ({ own: name, under: root ? null : name })}
          shown={shown}
        />
      )}
    </ConfigCard>
  );
};

// What the server calls a node, and what starts the names of those under it.
type Naming = (name: string) => { own: string; under: string | null };

// The protocol a link named is brought into view when it is first drawn.
const reveal = (node: HTMLLIElement | null): void => {
  if (node !== null && typeof node.scrollIntoView === "function") {
    node.scrollIntoView({ block: "start" });
  }
};

const Tree: FC<{
  nodes: SentinelNodeInfo[];
  label: string;
  named: Naming;
  shown: readonly string[];
}> = ({ nodes, label, named, shown }) => (
  <ul className={styles.tree} aria-label={label}>
    {nodes.map((node, i) => (
      // A list's nodes can share a name, so the position keeps keys apart.
      <Node
        key={`${i}:${node.name}`}
        node={node}
        names={named(node.name)}
        shown={shown}
      />
    ))}
  </ul>
);

const Node: FC<{
  node: SentinelNodeInfo;
  names: ReturnType<Naming>;
  shown: readonly string[];
}> = ({ node, names, shown }) => {
  const params = Object.entries(node.params);
  const isShown = node.kind === "protocol" && shown.includes(names.own);
  return (
    <li
      className={clsx(styles.node, isShown && styles.shown)}
      ref={isShown ? reveal : undefined}
      aria-current={isShown ? "true" : undefined}
    >
      <div className={styles.nodeHead}>
        <span className={styles.nodeName}>{node.name}</span>
        {node.registry_name !== node.name && (
          <span className={styles.registry}>{node.registry_name}</span>
        )}
        {node.kind && <span className={styles.kind}>{node.kind}</span>}
        {node.version !== null && (
          <span className={styles.kind}>v{node.version}</span>
        )}
        {node.stages && node.stages.length > 0 && (
          <ul className={styles.stages} aria-label="Stages">
            {node.stages.map((stage) => (
              <li key={stage} className={styles.chip}>
                {STAGE_NAME[stage]}
              </li>
            ))}
          </ul>
        )}
      </div>
      {params.length > 0 && (
        <dl className={styles.params}>
          {params.map(([key, value]) => {
            const text = paramText(value);
            return (
              <div key={key} className={styles.param}>
                <dt>{key}</dt>
                <dd title={text}>{text}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {node.children.map((group) => (
        <div key={group.param} className={styles.children}>
          <div className={styles.childParam}>{group.param}</div>
          <Tree
            nodes={group.nodes}
            label={group.param}
            named={(name) => {
              const own = childName(names.under, name);
              return { own, under: own };
            }}
            shown={shown}
          />
        </div>
      ))}
    </li>
  );
};
