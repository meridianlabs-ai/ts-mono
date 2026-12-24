import clsx from "clsx";
import { FC, RefObject, useRef, useState } from "react";
import { Outlet, useLocation, useMatches } from "react-router";

import { useMountEffect } from "@tsmono/react/hooks";

import { LiveContext } from "../server/live";
import { usePollHealth, useRefetchPolled, useStatus } from "../server/polled";

import { Footer } from "./Footer";
import { Header } from "./Header";
import { NoticeBand } from "./NoticeBand";
import styles from "./Shell.module.css";
import { useNow } from "./useNow";

/** What a route says of its page, for the shell to lay it out by. */
export interface PageHandle {
  /** The page shows the notice band. */
  notice?: boolean;
  /** The page is a list that fills the content area, edge to edge. */
  fill?: boolean;
  /** What the page is called, said to a screen reader on arriving at it. */
  name?: string;
}

const showsNotice = (handle: unknown): boolean =>
  typeof handle === "object" &&
  handle !== null &&
  "notice" in handle &&
  handle.notice === true;

const fillsContent = (handle: unknown): boolean =>
  typeof handle === "object" &&
  handle !== null &&
  "fill" in handle &&
  handle.fill === true;

const nameOf = (handle: unknown): string | undefined =>
  typeof handle === "object" &&
  handle !== null &&
  "name" in handle &&
  typeof handle.name === "string"
    ? handle.name
    : undefined;

// Mounted afresh for each address, so that arriving at a page from another
// moves the focus to the page: the row or link that led there is gone, and
// the focus would otherwise fall to the top of the document, with nothing
// said. The first page shown is not arrived at, nor is the one the bare
// address leads to, and the focus is left where the browser put it.
const Arrival: FC<{
  path: string;
  fromRef: RefObject<string | null>;
  pageRef: RefObject<HTMLElement | null>;
}> = ({ path, fromRef, pageRef }) => {
  useMountEffect(() => {
    const before = fromRef.current;
    fromRef.current = path;
    if (before !== null && before !== "/" && before !== path) {
      pageRef.current?.focus({ preventScroll: true });
    }
  });
  return null;
};

export const Shell: FC = () => {
  const [live, setLive] = useState(true);
  const { data } = useStatus(live);
  const { updatedAt, failure } = usePollHealth();
  const refetchPolled = useRefetchPolled();
  const now = useNow(1000);
  // Held here, not in the band, so a page without the band keeps it dismissed.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const matches = useMatches();
  const pageShowsNotice = matches.some((match) => showsNotice(match.handle));
  const pageFills = matches.some((match) => fillsContent(match.handle));
  const pageName = matches
    .map((match) => nameOf(match.handle))
    .findLast((name) => name !== undefined);
  const { pathname } = useLocation();
  const pageRef = useRef<HTMLElement | null>(null);
  const fromRef = useRef<string | null>(null);
  const notice = data?.notice ?? null;

  const handleLiveChange = (next: boolean): void => {
    setLive(next);
    if (next) refetchPolled();
  };

  return (
    <div className={styles.shell}>
      <Header status={data} now={now} />
      {/* Always there, so a notice that arrives with a later poll is
          announced, politely; empty, it takes no space. */}
      <div role="status" aria-label="Notice">
        {pageShowsNotice && notice !== null && notice !== dismissed && (
          <NoticeBand notice={notice} onDismiss={() => setDismissed(notice)} />
        )}
      </div>
      <main
        ref={pageRef}
        tabIndex={-1}
        aria-label={pageName}
        className={clsx(styles.content, pageFills && styles.fill)}
      >
        <Arrival
          key={pathname}
          path={pathname}
          fromRef={fromRef}
          pageRef={pageRef}
        />
        <LiveContext.Provider value={live}>
          <Outlet />
        </LiveContext.Provider>
      </main>
      <Footer
        updatedAt={updatedAt}
        failure={failure}
        now={now}
        live={live}
        onLiveChange={handleLiveChange}
      />
    </div>
  );
};
