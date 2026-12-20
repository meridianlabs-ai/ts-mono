import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";

const containerId = "app";
const container = document.getElementById(containerId);
if (!container) {
  throw new Error(
    `Expected a container element with Id '${containerId}' but no such container element was present.`
  );
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
);
