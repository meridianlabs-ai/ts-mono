import { Navigate, RouteObject } from "react-router";

import { CallPage } from "./calls/CallPage";
import { CallsPage } from "./calls/CallsPage";
import { ConfigurationPage } from "./configuration/ConfigurationPage";
import { DecisionsPage } from "./decisions/DecisionsPage";
import { OverviewPage } from "./overview/OverviewPage";
import { SamplePage } from "./sessions/SamplePage";
import { SessionPage } from "./sessions/SessionPage";
import { SessionsPage } from "./sessions/SessionsPage";
import type { PageHandle } from "./shell/pageHandle";
import { Shell } from "./shell/Shell";

// The dashboards show the notice band and keep their margins; the lists reach
// the edges of the window.
const dashboard = (name: string, tab: string): PageHandle => ({
  notice: true,
  name,
  place: { tab },
});
const list = (name: string, tab: string): PageHandle => ({
  fill: true,
  name,
  place: { tab },
});
// The page of one session, sample or call fills the window as a list does.
const one = (name: string, of: "session" | "sample" | "call"): PageHandle => ({
  fill: true,
  name,
  place: { one: of },
});

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/overview" replace /> },
      {
        path: "overview",
        element: <OverviewPage />,
        handle: dashboard("Overview", "/overview"),
      },
      {
        path: "sessions",
        element: <SessionsPage />,
        handle: list("Sessions", "/sessions"),
      },
      {
        path: "sessions/:id",
        element: <SessionPage />,
        handle: one("Session", "session"),
      },
      {
        path: "sessions/samples/:id",
        element: <SamplePage />,
        handle: one("Sample", "sample"),
      },
      {
        path: "calls",
        element: <CallsPage />,
        handle: list("Calls", "/calls"),
      },
      { path: "calls/:id", element: <CallPage />, handle: one("Call", "call") },
      {
        path: "decisions",
        element: <DecisionsPage />,
        handle: list("Decisions", "/decisions"),
      },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        handle: dashboard("Configuration", "/configuration"),
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
