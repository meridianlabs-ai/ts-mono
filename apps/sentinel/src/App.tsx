import "@tsmono/theme/tokens";
import "@tsmono/theme/reset";
import "@tsmono/theme/components";
import "@tsmono/theme/utilities";
import "@tsmono/theme/base";
import "@tsmono/theme/vscode";

import { FC } from "react";
import type { DataRouter } from "react-router";
import { RouterProvider } from "react-router/dom";

import { useMountEffect } from "@tsmono/react/hooks";

import type { Server } from "./app/server/server";
import { useServer } from "./app/server/ServerProvider";

// Marks the place the router is at with the server it was opened on, where
// it isn't marked yet. After the router has told everyone of the place, so
// that none is told of the two out of order.
const markPlaces = (router: DataRouter, server: Server): (() => void) => {
  const mark = (): void => {
    queueMicrotask(() => {
      const { location, navigation } = router.state;
      if (navigation.state !== "idle") return;
      const state = server.marked(location.state);
      if (state === null) return;
      router
        .navigate(location, { replace: true, state, preventScrollReset: true })
        .catch(() => undefined);
    });
  };
  mark();
  return router.subscribe(mark);
};

export const App: FC<{ router: DataRouter }> = ({ router }) => {
  const server = useServer();
  useMountEffect(() => markPlaces(router, server));
  return <RouterProvider router={router} />;
};
