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

// The dashboards show the notice band and keep their margins; the lists reach
// the edges of the window.
const dashboard = (name: string): PageHandle => ({ notice: true, name });
const list = (name: string): PageHandle => ({ fill: true, name });

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      {
        path: "overview",
        element: <OverviewPage />,
        handle: dashboard("Overview"),
      },
      { path: "sessions", element: <SessionsPage />, handle: list("Sessions") },
      {
        path: "sessions/:id",
        element: <SessionPage />,
        handle: list("Session"),
      },
      {
        path: "sessions/samples/:id",
        element: <SamplePage />,
        handle: list("Sample"),
      },
      { path: "calls", element: <CallsPage />, handle: list("Calls") },
      { path: "calls/:id", element: <CallPage />, handle: list("Call") },
      {
        path: "decisions",
        element: <DecisionsPage />,
        handle: list("Decisions"),
      },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        handle: dashboard("Configuration"),
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
