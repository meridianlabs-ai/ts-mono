import { QueryClientProvider } from "@tanstack/react-query";
import {
  createContext,
  FC,
  Fragment,
  ReactNode,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";
import { useLocation } from "react-router";

import { ComponentStateProvider } from "@tsmono/react/state";

import { ApiProvider } from "../../state/api";
import { createComponentState } from "../shell/componentState";

import type { Server } from "./server";

const ServerContext = createContext<Server | undefined>(undefined);

export const useServer = (): Server => {
  const server = useContext(ServerContext);
  if (!server) {
    throw new Error("The page must be inside a <ServerProvider>.");
  }
  return server;
};

/**
 * Gives the pages the server's API and the query client of the server now
 * read. When the server starts again everything beneath is mounted afresh
 * on a new client, so nothing on the page is from the server before. What
 * the lists remember is the reader's and not the server's, so it is kept
 * above what is mounted afresh.
 */
export const ServerProvider: FC<{ server: Server; children: ReactNode }> = ({
  server,
  children,
}) => {
  const serving = useSyncExternalStore(server.subscribe, server.serving);
  const [remembered] = useState(createComponentState);
  return (
    <ServerContext.Provider value={server}>
      <ComponentStateProvider hooks={remembered}>
        <QueryClientProvider client={serving.client}>
          <ApiProvider api={server.api}>
            <Fragment key={serving.visit}>{children}</Fragment>
          </ApiProvider>
        </QueryClientProvider>
      </ComponentStateProvider>
    </ServerContext.Provider>
  );
};

/**
 * Whether the page at this place in the browser's history was opened on the
 * server now read. A session's, sample's, call's or task's number means one
 * of them on one server only, so a page opened on a server that has since
 * started again has no record to show: the number is another's now. A place
 * that doesn't say which server it was opened on is read from this one.
 */
export const useOpenedOnThisServer = (): boolean => {
  const server = useServer();
  const carried: unknown = useLocation().state;
  const serving = useSyncExternalStore(server.subscribe, server.serving);
  const opened = server.openedOn(carried);
  return opened === null || opened === serving.visit;
};
