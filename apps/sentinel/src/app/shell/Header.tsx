import clsx from "clsx";
import { FC, Fragment } from "react";
import { Link, useLocation, useMatches } from "react-router";

import { Icon } from "@tsmono/react/icons";

import { useCall, useSample, useSession } from "../server/polled";
import { pageNumber } from "../sessions/sessions";

import styles from "./Header.module.css";
import { TABS } from "./tabs";
import {
  callWhere,
  fromOf,
  nowhere,
  sampleWhere,
  sessionWhere,
  tabWhere,
  Where,
} from "./where";

/** What a route says of where its page is, for the header's trail. */
export type Place =
  /** A tab's own page, by the tab's path. */
  | { tab: string }
  /** The page of one session, sample or call, by the number in its address. */
  | { one: "session" | "sample" | "call" };

const placeOf = (handle: unknown): Place | undefined => {
  if (typeof handle !== "object" || handle === null) return undefined;
  if (!("place" in handle)) return undefined;
  const place = handle.place;
  if (typeof place !== "object" || place === null) return undefined;
  if ("tab" in place && typeof place.tab === "string") {
    return { tab: place.tab };
  }
  if (
    "one" in place &&
    (place.one === "session" || place.one === "sample" || place.one === "call")
  ) {
    return { one: place.one };
  }
  return undefined;
};

// The trail at the left, the tabs at the right. A part of the trail is cut
// with an ellipsis where the window is too narrow for it, the ones in the
// middle first, and says its whole name in a hover tip.
const Bar: FC<{ where: Where }> = ({ where }) => {
  const last = where.parts.length - 1;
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
                aria-current="page"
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
            aria-current={tab.path === where.tab ? "page" : undefined}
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
  return <Bar where={callWhere(useCall(number).data, from)} />;
};

/**
 * The top bar: where the page in view is, as a trail from "Sentinel", and
 * the tabs. The page of one session, sample or call reads the same answer
 * its page does, for the names in its trail.
 */
export const Header: FC = () => {
  const match = useMatches().at(-1);
  const place = placeOf(match?.handle);
  if (place === undefined) return <Bar where={{ tab: null, parts: [] }} />;
  if ("tab" in place) return <Bar where={tabWhere(place.tab)} />;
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
