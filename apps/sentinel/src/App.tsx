import "@tsmono/theme/tokens";
import "@tsmono/theme/reset";
import "@tsmono/theme/components";
import "@tsmono/theme/utilities";
import "@tsmono/theme/base";
import "@tsmono/theme/vscode";

import { FC } from "react";
import type { DataRouter } from "react-router";
import { RouterProvider } from "react-router/dom";

export const App: FC<{ router: DataRouter }> = ({ router }) => (
  <RouterProvider router={router} />
);
