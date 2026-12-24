import { Navigate, RouteObject } from "react-router";

import { ConfigurationPage } from "./configuration/ConfigurationPage";
import { DecisionsPage } from "./decisions/DecisionsPage";
import { OverviewPage } from "./overview/OverviewPage";
import { PageHandle, Shell } from "./shell/Shell";

const withNotice: PageHandle = { notice: true };

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      { path: "overview", element: <OverviewPage />, handle: withNotice },
      { path: "decisions", element: <DecisionsPage /> },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        handle: withNotice,
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
