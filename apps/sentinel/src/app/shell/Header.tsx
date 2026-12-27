import clsx from "clsx";
import { FC, Fragment } from "react";
import { Link, useLocation, useMatches } from "react-router";

import { Icon } from "@tsmono/react/icons";

import type { TaskSource } from "../../types/api-types";
import {
  useCall,
  useSample,
  useSession,
  useSessions,
  useTask,
} from "../server/polled";
import { pageNumber } from "../sessions/sessions";
import { taskOf } from "../tasks/tasks";

import styles from "./Header.module.css";
import { pageHandleOf } from "./pageHandle";
import { TABS } from "./tabs";
import {
  callWhere,
  fromOf,
  nowhere,
  sampleWhere,
  sessionWhere,
  tabWhere,
  taskWhere,
  Where,
} from "./where";

// The trail at the left, the tabs at the right. A part of the trail is cut
// with an ellipsis where the window is too narrow for it, the ones in the
// middle first, and says its whole name in a hover tip.
const Bar: FC<{ where: Where }> = ({ where }) => {
  const last = where.parts.length - 1;
  // On a tab's own page the lit tab is what says "current page"; the trail's
  // one part would say it a second time.
  const current = where.parts.length > 1 || where.tab === null;
  return (
    <header className={styles.header}>
      <nav aria-label="Where you are" className={styles.trail}>
        <Icon name="approve" className={styles.icon} />
        <h1 className={styles.title}>
          <Link to="/overview">Sentinel</Link>
        </h1>
        {where.parts.map((part, i) => (
          <Fragment key={i}>
            <span aria-hidden="true" className={styles.then}>
              ›
            </span>
            {part.to !== undefined && i < last ? (
              <Link
                to={part.to}
                title={part.label}
                className={clsx(styles.part, i > 0 && styles.middle)}
              >
                {part.label}
              </Link>
            ) : (
              <span
                aria-current={current ? "page" : undefined}
                title={part.label}
                className={clsx(styles.part, styles.here)}
              >
                {part.label}
              </span>
            )}
          </Fragment>
        ))}
      </nav>
      <nav
        aria-label="Sections"
        className={clsx("nav", "nav-pills", styles.tabs)}
      >
        {TABS.map((tab) => (
          <Link
            key={tab.path}
            to={tab.path}
            // Under a tab's own page the trail's last part is the current
            // page, and the lit tab says only which section it is in.
            aria-current={
              tab.path !== where.tab ? undefined : current ? "true" : "page"
            }
            className={clsx(
              "nav-link",
              styles.tab,
              tab.path === where.tab && "active"
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </header>
  );
};

const SessionBar: FC<{ number: number }> = ({ number }) => (
  <Bar where={sessionWhere(useSession(number).data)} />
);

const SampleBar: FC<{ number: number }> = ({ number }) => (
  <Bar where={sampleWhere(useSample(number).data)} />
);

const CallBar: FC<{ number: number }> = ({ number }) => {
  const from = fromOf(useLocation().state);
  const sessions = useSessions();
  const held = sessions.data?.sessions ?? (sessions.failing ? null : undefined);
  return <Bar where={callWhere(useCall(number).data, from, held)} />;
};

const TaskBar: FC<{ registered: TaskSource; number: number }> = ({
  registered,
  number,
}) => <Bar where={taskWhere(useTask(registered, number).data)} />;

/**
 * The top bar: where the page in view is, as a trail from "Sentinel", and
 * the tabs. The page of one session, sample or call reads the same answer
 * its page does, for the names in its trail.
 */
export const Header: FC = () => {
  const match = useMatches().at(-1);
  const place = pageHandleOf(match?.handle).place;
  if (place === undefined) return <Bar where={{ tab: null, parts: [] }} />;
  if ("tab" in place) return <Bar where={tabWhere(place.tab)} />;
  if (place.one === "task") {
    const task = taskOf(match?.params.registered, match?.params.task);
    return task === null ? (
      <Bar where={nowhere(place.one)} />
    ) : (
      <TaskBar registered={task.registered} number={task.number} />
    );
  }
  const number = pageNumber(match?.params.id);
  if (number === null) return <Bar where={nowhere(place.one)} />;
  return place.one === "session" ? (
    <SessionBar number={number} />
  ) : place.one === "sample" ? (
    <SampleBar number={number} />
  ) : (
    <CallBar number={number} />
  );
};
