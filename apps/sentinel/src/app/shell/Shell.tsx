import clsx from "clsx";
import { FC, useState } from "react";
import { Outlet, useMatches } from "react-router";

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
      <main className={clsx(styles.content, pageFills && styles.fill)}>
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
