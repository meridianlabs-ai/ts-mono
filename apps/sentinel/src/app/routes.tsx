import { Navigate, RouteObject } from "react-router";

import { CallPage } from "./calls/CallPage";
import { CallsPage } from "./calls/CallsPage";
import { ConfigurationPage } from "./configuration/ConfigurationPage";
import { DecisionsPage } from "./decisions/DecisionsPage";
import { OverviewPage } from "./overview/OverviewPage";
import { SamplePage } from "./sessions/SamplePage";
import { SessionPage } from "./sessions/SessionPage";
import { SessionsPage } from "./sessions/SessionsPage";
import { PageHandle, Shell } from "./shell/Shell";

const withNotice: PageHandle = { notice: true };
// The lists reach the edges of the window; the dashboards keep their margins.
const list: PageHandle = { fill: true };

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      { path: "overview", element: <OverviewPage />, handle: withNotice },
      { path: "sessions", element: <SessionsPage />, handle: list },
      { path: "sessions/:id", element: <SessionPage />, handle: list },
      {
        path: "sessions/samples/:id",
        element: <SamplePage />,
        handle: list,
      },
      { path: "calls", element: <CallsPage />, handle: list },
      { path: "calls/:id", element: <CallPage />, handle: list },
      { path: "decisions", element: <DecisionsPage />, handle: list },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        handle: withNotice,
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
