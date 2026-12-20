import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createHashRouter } from "react-router";

import { apiServer } from "./api/api-server";
import { App } from "./App";
import { routes } from "./app/routes";
import { createQueryClient } from "./app/server/queryClient";
import { ApiProvider } from "./state/api";

const containerId = "app";
const container = document.getElementById(containerId);
if (!container) {
  throw new Error(
    `Expected a container element with Id '${containerId}' but no such container element was present.`
  );
}

const queryClient = createQueryClient(() => {
  window.location.assign("login");
});
const api = apiServer();
// The hash keeps every page at "/", the one path the server serves the app on.
const router = createHashRouter(routes);

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ApiProvider api={api}>
        <App router={router} />
      </ApiProvider>
    </QueryClientProvider>
  </StrictMode>
);
