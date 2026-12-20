import { FC, useState } from "react";
import { Outlet, useMatches } from "react-router";

import { useStatus } from "../server/useStatus";

import { Footer } from "./Footer";
import { Header } from "./Header";
import { NoticeBand } from "./NoticeBand";
import styles from "./Shell.module.css";
import { useNow } from "./useNow";

export interface PageHandle {
  notice: boolean;
}

const showsNotice = (handle: unknown): boolean =>
  typeof handle === "object" &&
  handle !== null &&
  "notice" in handle &&
  handle.notice === true;

export const Shell: FC = () => {
  const [live, setLive] = useState(true);
  const { data, error, updatedAt, refetch } = useStatus(live);
  const now = useNow(1000);
  // Held here, not in the band, so a page without the band keeps it dismissed.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const pageShowsNotice = useMatches().some((match) =>
    showsNotice(match.handle)
  );
  const notice = data?.notice ?? null;

  const handleLiveChange = (next: boolean): void => {
    setLive(next);
    if (next) refetch();
  };

  return (
    <div className={styles.shell}>
      <Header status={data} now={now} />
      {pageShowsNotice && notice !== null && notice !== dismissed && (
        <NoticeBand notice={notice} onDismiss={() => setDismissed(notice)} />
      )}
      <main className={styles.content}>
        <Outlet />
      </main>
      <Footer
        updatedAt={data ? updatedAt : undefined}
        unreachable={error !== null}
        now={now}
        live={live}
        onLiveChange={handleLiveChange}
      />
    </div>
  );
};
