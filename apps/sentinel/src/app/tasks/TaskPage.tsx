import { FC, useState } from "react";
import { Navigate, useParams } from "react-router";

import { CopyButton } from "@tsmono/react/components";

import type { TaskSource } from "../../types/api-types";
import { ConfigCard } from "../configuration/ConfigCard";
import { Code, CountFigure, Detail, Instead } from "../list/Detail";
import { useTask } from "../server/polled";
import { pageNumber } from "../sessions/sessions";

import { Samples } from "./Samples";
import styles from "./TaskPage.module.css";
import { HIDDEN_TASK, taskOf, taskPath, taskSamplePath } from "./tasks";
import { Block, Metadata, Section, Tools } from "./Text";

/** Shown where an address names no task or sample the server has. */
export const NoSuch: FC<{ title: string; what: string }> = ({
  title,
  what,
}) => (
  <Instead title={title}>
    <p>
      This {what} is no longer available. The Tasks page lists the tasks the
      server has now.
    </p>
  </Instead>
);

const Held: FC<{ registered: TaskSource; number: number }> = ({
  registered,
  number,
}) => {
  const { data, failing } = useTask(registered, number);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  if (data === undefined) {
    return failing ? (
      <Instead title="Task">
        <p>Couldn&apos;t load the task.</p>
      </Instead>
    ) : (
      <Instead title="Task" busy>
        <p>Loading…</p>
      </Instead>
    );
  }
  const task = data.task;
  if (task === null) return <NoSuch title="Task" what="task" />;
  return (
    <Detail
      name={task.task ?? HIDDEN_TASK}
      tip={task.task ?? undefined}
      kind="Task"
      id={
        task.registered === "eval" && task.eval_id !== null ? (
          <>
            from eval <Code>{task.eval_id}</Code>
          </>
        ) : task.registered === "eval" ? (
          "from an eval"
        ) : task.path !== null ? (
          <>
            from{" "}
            <span className={styles.path} title={task.path}>
              <Code>{task.path}</Code>
            </span>
            <CopyButton
              value={task.path}
              className={styles.copy}
              ariaLabel="Copy the file's path"
              title="Copy the file's path"
            />
          </>
        ) : (
          "from the tasks folder"
        )
      }
      about={[]}
      figures={
        <>
          <CountFigure label="Samples" value={task.samples_total} />
          {task.registered === "file" ? (
            <CountFigure label="Tools" value={task.tools_total} />
          ) : (
            <CountFigure label="Epochs" value={task.epochs} />
          )}
        </>
      }
    >
      <div className={styles.page} ref={setScroller}>
        <ConfigCard title="Task details" heading="h3">
          <div className={styles.facts}>
            <Section title="Description">
              <Block text={task.description} />
            </Section>
            {task.registered === "file" && (
              <Section title="Tools">
                <Tools tools={task.tools} total={task.tools_total} />
              </Section>
            )}
            <Section title="Metadata">
              <Metadata id="task-metadata" metadata={task.metadata} />
            </Section>
          </div>
        </ConfigCard>
        <Samples task={task} failing={failing} scroller={scroller} />
      </div>
    </Detail>
  );
};

/**
 * One task's page: its name, where it came from and its counts, over its
 * description, tools and metadata, and then its samples.
 */
export const TaskPage: FC = () => {
  const params = useParams();
  const task = taskOf(params.registered, params.task);
  // Keyed, so one task's samples and search are never shown as another's.
  return task === null ? (
    <NoSuch title="Task" what="task" />
  ) : (
    <Held
      key={`${task.registered}/${task.number}`}
      registered={task.registered}
      number={task.number}
    />
  );
};

/** The address a sample once had a page at: it opens the sample on its task's page. */
export const TaskSampleRedirect: FC = () => {
  const params = useParams();
  const task = taskOf(params.registered, params.task);
  const sample = pageNumber(params.sample);
  return task === null ? (
    <NoSuch title="Task" what="task" />
  ) : (
    <Navigate
      to={
        sample === null
          ? taskPath(task.registered, task.number)
          : taskSamplePath(task.registered, task.number, sample)
      }
      replace
    />
  );
};
