import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { apiServer } from "./api/api-server";
import { App } from "./App";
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

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ApiProvider api={api}>
        <App />
      </ApiProvider>
    </QueryClientProvider>
  </StrictMode>
);
