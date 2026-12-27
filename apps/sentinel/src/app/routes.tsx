import { Navigate, RouteObject } from "react-router";

import { CallPage } from "./calls/CallPage";
import { CallsPage } from "./calls/CallsPage";
import { ConfigurationPage } from "./configuration/ConfigurationPage";
import { OverviewPage } from "./overview/OverviewPage";
import { SamplePage } from "./sessions/SamplePage";
import { SessionPage } from "./sessions/SessionPage";
import { SessionsPage } from "./sessions/SessionsPage";
import type { PageHandle } from "./shell/pageHandle";
import { Shell } from "./shell/Shell";
import { TaskPage, TaskSampleRedirect } from "./tasks/TaskPage";
import { TasksPage } from "./tasks/TasksPage";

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
// The page of one session, sample, call or task fills the window as a list does.
const one = (
  name: string,
  of: "session" | "sample" | "call" | "task"
): PageHandle => ({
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
      // The Decisions list is part of Calls now; an old address opens Calls.
      { path: "decisions", element: <Navigate to="/calls" replace /> },
      {
        path: "tasks",
        element: <TasksPage />,
        handle: list("Tasks", "/tasks"),
      },
      {
        path: "tasks/:registered/:task",
        element: <TaskPage />,
        handle: one("Task", "task"),
      },
      {
        path: "tasks/:registered/:task/samples/:sample",
        // A sample opens on its task's page now; its old address leads there.
        element: <TaskSampleRedirect />,
        handle: one("Task", "task"),
      },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        // It scrolls its own sections, under a list of them that stays put.
        handle: { ...dashboard("Configuration", "/configuration"), fill: true },
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
