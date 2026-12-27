import clsx from "clsx";
import { FC, ReactElement, ReactNode, useId } from "react";

import { MetaDataGrid } from "@tsmono/inspect-components/content";
import { ContentTrustProvider } from "@tsmono/react/components";

import type {
  CutText,
  MetadataInfo,
  TaskMessage,
  TaskToolInfo,
} from "../../types/api-types";
import { formatCount } from "../overview/calls";

import styles from "./Text.module.css";

/** A part of a task's page or a sample's: its heading over what it holds. */
export const Section: FC<{ title: string; children: ReactNode }> = ({
  title,
  children,
}) => {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h3 id={id} className={styles.heading}>
        {title}
      </h3>
      {children}
    </section>
  );
};

const CutNote: FC = () => (
  <p className={styles.cut}>
    The server shortened this text. This is the first part.
  </p>
);

// What the grid is given in place of a string. The grid reads a string that
// looks like JSON as JSON and trims the rest, either of which can change
// what the file said, so every string reaches it already drawn.
type Written =
  | { _html: ReactElement }
  | boolean
  | null
  | Written[]
  | { [key: string]: Written };

const asWritten = (value: unknown): Written => {
  if (typeof value === "string") {
    return { _html: <pre className={styles.value}>{value}</pre> };
  }
  // The grid draws an empty list or mapping as nothing at all.
  if (Array.isArray(value)) {
    return value.length === 0
      ? { _html: <span>[]</span> }
      : value.map(asWritten);
  }
  if (typeof value === "object" && value !== null) {
    if (Object.keys(value).length === 0) return { _html: <span>{"{}"}</span> };
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, asWritten(inner)])
    );
  }
  // The grid rounds a number to five decimal places, so a number reaches it
  // drawn too, with every digit the server sent.
  if (typeof value === "number") return { _html: <span>{String(value)}</span> };
  return typeof value === "boolean" ? value : null;
};

/**
 * A text the tasks file gave, as plain text with its line breaks kept, or
 * "none" where it gave none.
 */
export const Block: FC<{ text: CutText | null }> = ({ text }) =>
  text === null ? (
    <p className={styles.none}>none</p>
  ) : (
    <>
      <pre className={styles.text}>{text.text}</pre>
      {text.cut && <CutNote />}
    </>
  );

/**
 * The metadata of a task or a sample, in the grid the other viewers show
 * metadata in, or "none" where there is none. The grid is told the content
 * is untrusted, and every string reaches it already drawn, so it shows each
 * text as written: no markdown, no link and no image is made of it, and a
 * string that looks like JSON stays a string.
 */
export const Metadata: FC<{ id: string; metadata: MetadataInfo | null }> = ({
  id,
  metadata,
}) => {
  if (metadata === null) return <p className={styles.none}>none</p>;
  const shown = metadata.entries.length;
  return (
    <>
      {shown > 0 && (
        <ContentTrustProvider value="untrusted">
          <MetaDataGrid
            id={id}
            entries={metadata.entries.map(([name, value]) => ({
              name,
              value: asWritten(value),
            }))}
            options={{ striped: true }}
          />
        </ContentTrustProvider>
      )}
      {metadata.total > shown && (
        <p className={styles.cut}>
          The server lists the first {formatCount(shown)} of{" "}
          {formatCount(metadata.total)} metadata entries.
        </p>
      )}
    </>
  );
};

/** A sample's input given as chat messages: each with who it is from. */
export const Messages: FC<{
  messages: TaskMessage[];
  total: number;
  cut: boolean;
}> = ({ messages, total, cut }) => (
  <>
    {messages.length === 0 && <p className={styles.none}>none</p>}
    {messages.map((message, index) => (
      <div key={index} className={styles.message}>
        <p className={styles.role}>{message.role}</p>
        <pre className={styles.text}>{message.text}</pre>
      </div>
    ))}
    {total > messages.length && (
      <p className={styles.cut}>
        The server lists the first {formatCount(messages.length)} of{" "}
        {formatCount(total)} messages.
      </p>
    )}
    {cut && <CutNote />}
  </>
);

/** A task's own tools: the name the model sees, and the tool it stands for. */
export const Tools: FC<{ tools: TaskToolInfo[]; total: number }> = ({
  tools,
  total,
}) =>
  tools.length === 0 ? (
    <p className={styles.none}>none</p>
  ) : (
    <>
      <ul className={styles.tools}>
        {tools.map((tool) => (
          <li key={tool.name}>
            <span className={styles.code}>{tool.name}</span>{" "}
            <span className={clsx(styles.code, styles.registry)}>
              ({tool.registry_name})
            </span>
          </li>
        ))}
      </ul>
      {total > tools.length && (
        <p className={styles.cut}>
          The server lists the first {formatCount(tools.length)} of{" "}
          {formatCount(total)} tools.
        </p>
      )}
    </>
  );
