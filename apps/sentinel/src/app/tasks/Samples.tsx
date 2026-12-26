import clsx from "clsx";
import { FC, ReactNode, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { useProperty, useRevealSelection } from "@tsmono/react/hooks";
import { Icon } from "@tsmono/react/icons";
import { VirtualList } from "@tsmono/react/virtual";
import type { VirtualListHandle } from "@tsmono/react/virtual";

import type {
  CutText,
  TaskDetail,
  TaskSampleInfo,
  TaskSource,
} from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { formatCount, plural } from "../overview/calls";
import { useTaskSample } from "../server/polled";
import { pageNumber } from "../sessions/sessions";

import styles from "./Samples.module.css";
import { matchesSearch, SAMPLE_PARAM, samplesTally } from "./tasks";
import { Block, Messages, Metadata, Section } from "./Text";

const UNAVAILABLE =
  "This sample's details are not available right now. They are available while the sample is running.";

// The card's header and the column headings stay at the top of the page as
// it scrolls, so a row the list scrolls to must stop under them.
const HEAD_PX = 67;

// A closed row's height, for rows not yet drawn: an id over three lines.
const ROW_PX = 72;

const Preview: FC<{ text: CutText | null }> = ({ text }) => (
  <span className={styles.lines}>
    {text !== null && (
      <>
        {text.text}
        {text.cut && "…"}
      </>
    )}
  </span>
);

const Full: FC<{ registered: TaskSource; task: number; number: number }> = ({
  registered,
  task,
  number,
}) => {
  const { data, failing } = useTaskSample(registered, task, number);
  if (data === undefined) {
    return (
      <p className={styles.note} aria-busy={!failing}>
        {failing ? "The sample could not be read." : "Loading…"}
      </p>
    );
  }
  const sample = data.sample;
  if (sample === null || !sample.details) {
    return <p className={styles.note}>{UNAVAILABLE}</p>;
  }
  return (
    <>
      <Section title="Description">
        <Block text={sample.description} />
      </Section>
      <Section title="Input">
        {sample.messages === null ? (
          <Block text={sample.input} />
        ) : (
          <Messages
            messages={sample.messages}
            total={sample.messages_total}
            cut={sample.messages_cut}
          />
        )}
      </Section>
      <Section title="Metadata">
        <Metadata id={`sample-metadata-${number}`} metadata={sample.metadata} />
      </Section>
    </>
  );
};

const Row: FC<{
  task: TaskDetail;
  sample: TaskSampleInfo;
  open: boolean;
  onToggle: () => void;
}> = ({ task, sample, open, onToggle }) => {
  const id = useId();
  const label = `Sample ${sample.sample_id}`;
  const cells = (
    <>
      <span className={styles.number}>{formatCount(sample.number)}</span>
      <span className={styles.id}>{sample.sample_id}</span>
    </>
  );
  if (!sample.details) {
    return (
      <article className={styles.row} aria-label={label}>
        <div className={clsx(styles.summary, styles.plain)}>
          <span />
          {cells}
        </div>
      </article>
    );
  }
  return (
    <article
      className={clsx(styles.row, open && styles.open)}
      aria-label={label}
    >
      <button
        type="button"
        className={styles.summary}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
      >
        <Icon
          name={open ? "chevronDown" : "chevronRight"}
          className={styles.chevron}
        />
        {cells}
        {!open && <Preview text={sample.description} />}
        {!open && <Preview text={sample.input} />}
      </button>
      {open && (
        <div id={id} className={styles.full}>
          <Full
            registered={task.registered}
            task={task.number}
            number={sample.number}
          />
        </div>
      )}
    </article>
  );
};

// Mounts with the list, so that a sample a link names is scrolled to once
// the list can scroll.
const Rows: FC<{
  listId: string;
  samples: TaskSampleInfo[];
  arrivedAt: number | null;
  scroller: HTMLElement;
  renderRow: (index: number, sample: TaskSampleInfo) => ReactNode;
}> = ({ listId, samples, arrivedAt, scroller, renderRow }) => {
  const list = useRef<VirtualListHandle | null>(null);
  useRevealSelection(
    arrivedAt === null ? null : String(arrivedAt),
    samples,
    (sample) => String(sample.number),
    (index) =>
      list.current?.scrollToIndex({ index, align: "start", behavior: "auto" })
  );
  return (
    <VirtualList<TaskSampleInfo>
      persistenceKey={listId}
      persistScroll={false}
      ref={list}
      scrollRef={scroller}
      embedded
      scrollPaddingStart={HEAD_PX}
      estimatedItemHeight={ROW_PX}
      data={samples}
      renderRow={renderRow}
      // The rows are ordinary page text to the browser's own find.
      itemSearchText={null}
      smoothScroll={false}
    />
  );
};

/**
 * A task's samples, in order, in a card of their own: each row with the
 * start of its description and input, and opened in place to show all of
 * them. The page scrolls them, and only the rows in view are drawn. The
 * address says which sample is open, so a link opens the same one.
 */
export const Samples: FC<{
  task: TaskDetail;
  failing: boolean;
  /** The page's scrolling element, which the rows scroll in. */
  scroller: HTMLElement | null;
}> = ({ task, failing, scroller }) => {
  const listId = useId();
  const [search, setSearch] = useProperty<string>(
    `task/${task.registered}/${task.number}/samples`,
    "search",
    { defaultValue: "" }
  );
  const [params, setParams] = useSearchParams();
  const open = pageNumber(params.get(SAMPLE_PARAM) ?? undefined);
  const [arrivedAt] = useState(open);

  const toggle = (number: number): void => {
    setParams(
      (now) => {
        const next = new URLSearchParams(now);
        if (open === number) next.delete(SAMPLE_PARAM);
        else next.set(SAMPLE_PARAM, String(number));
        return next;
      },
      { replace: true }
    );
  };

  const all = task.samples;
  const shown = all.filter((sample) => matchesSearch(sample, search));
  const count =
    all.length === 0
      ? undefined
      : shown.length < all.length
        ? {
            text: `Showing ${formatCount(shown.length)} of ${plural(all.length, "sample")}`,
          }
        : (samplesTally(all.length, task.samples_total) ?? {
            text: plural(all.length, "sample"),
          });
  const tally = count && (
    <span
      className={styles.count}
      title={"tip" in count ? count.tip : undefined}
    >
      {count.text}
    </span>
  );

  return (
    <ConfigCard
      title="Samples"
      heading="h3"
      cardClassName={styles.card}
      headClassName={styles.head}
      underHeader={
        shown.length > 0 && (
          <div className={clsx(styles.summary, styles.headings)} aria-hidden>
            <span />
            <span>#</span>
            <span>Sample</span>
            <span>Description</span>
            <span>Input</span>
          </div>
        )
      }
      control={
        all.length > 0 && (
          <span className={styles.controls}>
            {tally}
            <input
              type="search"
              className={styles.search}
              placeholder="Search samples"
              aria-label="Search samples"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
        )
      }
    >
      {task.registered === "eval" && all.length > 0 && (
        <p className={clsx(styles.note, styles.banner)}>
          A sample&apos;s description, input and metadata are available while it
          is running.
        </p>
      )}
      {failing && (
        <p className={clsx(styles.note, styles.banner)}>
          The task could not be read again. This is the last answer.
        </p>
      )}
      {all.length === 0 ? (
        <p className={clsx(styles.note, styles.banner)}>
          This task has no samples.
        </p>
      ) : shown.length === 0 ? (
        <p className={clsx(styles.note, styles.banner)}>
          No samples match the search.
        </p>
      ) : (
        <div className={styles.list}>
          {scroller !== null && (
            <Rows
              listId={listId}
              samples={shown}
              arrivedAt={arrivedAt}
              scroller={scroller}
              renderRow={(_, sample) => (
                <Row
                  task={task}
                  sample={sample}
                  open={open === sample.number}
                  onToggle={() => toggle(sample.number)}
                />
              )}
            />
          )}
        </div>
      )}
    </ConfigCard>
  );
};
