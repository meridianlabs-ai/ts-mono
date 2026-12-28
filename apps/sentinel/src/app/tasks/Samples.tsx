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

// Why a sample's row has nothing to open, by where its task came from.
const UNAVAILABLE: Record<TaskSource, string> = {
  eval: "The server has this sample's description, input and metadata only while the eval runs the sample.",
  file: "The server doesn't have this sample's description, input and metadata.",
};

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

const Full: FC<{
  registered: TaskSource;
  task: number;
  number: number;
  sampleId: string;
}> = ({ registered, task, number, sampleId }) => {
  // Read for this place and this id together. An eval can add samples,
  // which moves the ones after them down the list, and an answer for the
  // place that is another sample's is a failed read, never shown here.
  const { data, failing } = useTaskSample(registered, task, number, sampleId);
  if (data === undefined) {
    return (
      <p className={styles.note} aria-busy={!failing}>
        {failing ? "Couldn't load the sample." : "Loading…"}
      </p>
    );
  }
  const sample = data.sample;
  if (sample === null || !sample.details) {
    return <p className={styles.note}>{UNAVAILABLE[registered]}</p>;
  }
  return (
    <>
      {failing && (
        <p className={styles.note}>
          Couldn&apos;t update the sample. It may be out of date.
        </p>
      )}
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

// The open sample's details are read from the card, not from its row alone:
// the list draws only the rows in view, and a row scrolled out of view would
// otherwise let go of what it read.
const HoldOpen: FC<{
  registered: TaskSource;
  task: number;
  number: number;
  sampleId: string;
}> = ({ registered, task, number, sampleId }) => {
  useTaskSample(registered, task, number, sampleId);
  return null;
};

const Row: FC<{
  task: TaskDetail;
  sample: TaskSampleInfo;
  described: boolean;
  open: boolean;
  onToggle: () => void;
}> = ({ task, sample, described, open, onToggle }) => {
  const id = useId();
  const label = `Sample ${sample.sample_id}`;
  const cells = (
    <>
      <span className={styles.number}>{formatCount(sample.number)}</span>
      <span className={styles.id}>{sample.sample_id}</span>
    </>
  );
  if (!sample.details && !open) {
    return (
      <article className={styles.row} aria-label={label}>
        <div
          className={clsx(
            styles.summary,
            styles.plain,
            !described && styles.undescribed
          )}
        >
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
        className={clsx(styles.summary, !described && styles.undescribed)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
      >
        <Icon
          name={open ? "chevronDown" : "chevronRight"}
          className={styles.chevron}
        />
        {cells}
        {!open && described && <Preview text={sample.description} />}
        {!open && <Preview text={sample.input} />}
      </button>
      {open && (
        <div id={id} className={styles.full}>
          {sample.details ? (
            <Full
              registered={task.registered}
              task={task.number}
              number={sample.number}
              sampleId={sample.sample_id}
            />
          ) : (
            <p className={styles.note}>{UNAVAILABLE[task.registered]}</p>
          )}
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
  reveal: number | null;
  scroller: HTMLElement;
  renderRow: (index: number, sample: TaskSampleInfo) => ReactNode;
}> = ({ listId, samples, reveal, scroller, renderRow }) => {
  const list = useRef<VirtualListHandle | null>(null);
  useRevealSelection(
    reveal === null ? null : String(reveal),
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
  // What the reader's last click here changed the open sample from and to.
  // A sample the address names that is neither was arrived at by a link, and
  // is scrolled to. The click is forgotten as the address moves on: where it
  // came from once the address is where it led, and all of it once the
  // address is anywhere else. A click that closes an open sample above the
  // one it opens takes that sample's height from above the clicked row, so
  // that one click is scrolled to after all (`follow`).
  const [clicked, setClicked] = useState<{
    from: number | null;
    to: number | null;
    follow: boolean;
  } | null>(null);
  if (clicked !== null) {
    if (open === clicked.to) {
      if (clicked.from !== clicked.to)
        setClicked({ from: open, to: open, follow: clicked.follow });
    } else if (open !== clicked.from) {
      setClicked(null);
    }
  }
  const byClick =
    clicked !== null && (open === clicked.from || open === clicked.to);
  const reveal =
    byClick && !(clicked.follow && open === clicked.to) ? null : open;

  const toggle = (number: number): void => {
    setClicked({
      from: open,
      to: open === number ? null : number,
      // Only an open sample that is listed closes above the clicked one.
      follow:
        open !== null &&
        open < number &&
        task.samples.some((sample) => sample.number === open),
    });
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
  const detailed = all.filter((sample) => sample.details).length;
  // A column no sample has anything for is left out, and the other takes
  // its room.
  const described = all.some((sample) => sample.description);
  const opened = all.find((sample) => sample.number === open);
  // The open sample stays listed whatever the search: an eval's sample loses
  // the text the search matched as the eval ends it, and the row says so.
  const shown = all.filter(
    (sample) => sample.number === open || matchesSearch(sample, search)
  );
  const count =
    all.length === 0
      ? undefined
      : shown.length < all.length
        ? {
            text: `Showing ${formatCount(shown.length)} of ${plural(all.length, "sample")}`,
          }
        : (samplesTally(all.length, task.samples_total) ??
          (task.registered === "eval"
            ? {
                text: `${plural(all.length, "sample")} · details for ${formatCount(detailed)}`,
                tip: "The server has a sample's description, input and metadata while the eval runs the sample.",
              }
            : { text: plural(all.length, "sample") }));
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
          <div
            className={clsx(
              styles.summary,
              styles.headings,
              !described && styles.undescribed
            )}
            aria-hidden
          >
            <span />
            <span>#</span>
            <span>Sample</span>
            {described && <span>Description</span>}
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
      {failing && (
        <p className={clsx(styles.note, styles.banner)}>
          Couldn&apos;t update the task. These samples may be out of date.
        </p>
      )}
      {opened?.details && (
        <HoldOpen
          key={`${opened.number} ${opened.sample_id}`}
          registered={task.registered}
          task={task.number}
          number={opened.number}
          sampleId={opened.sample_id}
        />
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
              reveal={reveal}
              scroller={scroller}
              renderRow={(_, sample) => (
                <Row
                  // A row is one sample's, wherever the search leaves it in
                  // the list: the focus on its button never becomes another
                  // sample's.
                  key={`${sample.number} ${sample.sample_id}`}
                  task={task}
                  sample={sample}
                  described={described}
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
