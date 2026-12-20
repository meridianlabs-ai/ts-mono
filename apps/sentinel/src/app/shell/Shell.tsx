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
  const { data, error, updatedAt } = useStatus(live);
  const now = useNow(1000);
  const notice = useMatches().some((match) => showsNotice(match.handle));
  return (
    <div className={styles.shell}>
      <Header status={data} now={now} />
      {notice && <NoticeBand notice={data?.notice ?? null} />}
      <main className={styles.content}>
        <Outlet />
      </main>
      <Footer
        updatedAt={data ? updatedAt : undefined}
        unreachable={error !== null}
        now={now}
        live={live}
        onLiveChange={setLive}
      />
    </div>
  );
};
