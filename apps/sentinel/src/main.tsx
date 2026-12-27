import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter } from "react-router";

import { apiServer } from "./api/api-server";
import { App } from "./App";
import { routes } from "./app/routes";
import { createQueryClient } from "./app/server/queryClient";
import { createServer } from "./app/server/server";
import { ServerProvider } from "./app/server/ServerProvider";

const containerId = "app";
const container = document.getElementById(containerId);
if (!container) {
  throw new Error(
    `Expected a container element with Id '${containerId}' but no such container element was present.`
  );
}

// One query client for each server read: a server that starts again gets a
// new one, so nothing read from the server before it is shown as its own.
const server = createServer(apiServer(), () =>
  createQueryClient(() => {
    window.location.assign("login");
  })
);
// The hash keeps every page at "/", the one path the server serves the app on.
const router = createHashRouter(routes);

createRoot(container).render(
  <StrictMode>
    <ServerProvider server={server}>
      <App router={router} />
    </ServerProvider>
  </StrictMode>
);
