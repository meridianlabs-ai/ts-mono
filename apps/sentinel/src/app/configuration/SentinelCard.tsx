import { FC } from "react";

import type { UiSentinelNode } from "../../types/api-types";

import { ConfigCard } from "./ConfigCard";
import { paramText } from "./details";
import styles from "./Details.module.css";

export const SentinelCard: FC<{ nodes: UiSentinelNode[] }> = ({ nodes }) => (
  <ConfigCard title="Sentinel">
    {nodes.length === 0 ? (
      <p className={styles.message}>none</p>
    ) : (
      <Tree nodes={nodes} label="Sentinel" />
    )}
  </ConfigCard>
);

const Tree: FC<{ nodes: UiSentinelNode[]; label: string }> = ({
  nodes,
  label,
}) => (
  <ul className={styles.tree} aria-label={label}>
    {nodes.map((node, i) => (
      // A list's nodes can share a name, so the position keeps keys apart.
      <Node key={`${i}:${node.name}`} node={node} />
    ))}
  </ul>
);

const Node: FC<{ node: UiSentinelNode }> = ({ node }) => {
  const params = Object.entries(node.params);
  return (
    <li className={styles.node}>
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
                {stage}
              </li>
            ))}
          </ul>
        )}
      </div>
      {params.length > 0 && (
        <dl className={styles.params} aria-label="Params">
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
          <Tree nodes={group.nodes} label={group.param} />
        </div>
      ))}
    </li>
  );
};
