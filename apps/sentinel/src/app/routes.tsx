import { Navigate, RouteObject } from "react-router";

import { CallsPage } from "./calls/CallsPage";
import { ConfigurationPage } from "./configuration/ConfigurationPage";
import { DecisionsPage } from "./decisions/DecisionsPage";
import { OverviewPage } from "./overview/OverviewPage";
import { SamplesPage } from "./samples/SamplesPage";
import { PageHandle, Shell } from "./shell/Shell";
import { TasksPage } from "./tasks/TasksPage";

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
      { path: "calls", element: <CallsPage />, handle: list },
      { path: "samples", element: <SamplesPage />, handle: list },
      { path: "decisions", element: <DecisionsPage />, handle: list },
      { path: "tasks", element: <TasksPage />, handle: list },
      {
        path: "configuration",
        element: <ConfigurationPage />,
        handle: withNotice,
      },
      { path: "*", element: <Navigate to="/overview" replace /> },
    ],
  },
];
