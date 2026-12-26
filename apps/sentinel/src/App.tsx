import "@tsmono/theme/tokens";
import "@tsmono/theme/reset";
import "@tsmono/theme/components";
import "@tsmono/theme/utilities";
import "@tsmono/theme/base";
import "@tsmono/theme/vscode";

import { FC, useState } from "react";
import type { DataRouter } from "react-router";
import { RouterProvider } from "react-router/dom";

import { ComponentStateProvider } from "@tsmono/react/state";

import { createComponentState } from "./app/shell/componentState";

export const App: FC<{ router: DataRouter }> = ({ router }) => {
  // What each list remembers as the reader moves between pages.
  const [remembered] = useState(createComponentState);
  return (
    <ComponentStateProvider hooks={remembered}>
      <RouterProvider router={router} />
    </ComponentStateProvider>
  );
};
