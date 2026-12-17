import { useEventListener } from "@tsmono/react/hooks";
import { basename, getVscodeApi } from "@tsmono/util";

import { useLoggingNavigate } from "../../debugging/navigationDebugging";
import { kScannerQueryParam, scanRoute } from "../../router/url";
import { useStoreApi, type StoreState } from "../../state/store";
import { useAppConfig } from "../server/useAppConfig";

export interface UpdateStateMessage {
  type: "updateState";
  url: string;
  scanner?: string;
  extensionProtocolVersion?: number;
}

export interface UpdateRouteMessage {
  type: "updateRoute";
  route: string;
  mode: "full" | "single-file";
  extensionProtocolVersion?: number;
}

export type AppMessage = UpdateStateMessage | UpdateRouteMessage;

function isAppMessage(value: unknown): value is AppMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    (value.type === "updateState" || value.type === "updateRoute")
  );
}

/**
 * Checks for embedded state in the HTML document and parses it.
 * Returns scan directory and name if embedded state exists and is valid.
 */
export function getEmbeddedAppMessage(): AppMessage | null {
  const embeddedState = document.getElementById("scanview-state");

  if (
    !(embeddedState instanceof HTMLScriptElement) ||
    !embeddedState.textContent
  ) {
    return null;
  }

  try {
    const state: unknown = JSON.parse(embeddedState.textContent);
    if (isAppMessage(state)) {
      return state;
    }
    console.error("Invalid data in the scanview-state element.");
  } catch (error) {
    console.error("Failed to parse embedded state:", error);
  }

  return null;
}

export function embeddedRoute(
  message: AppMessage | null,
  scansDir: string
): string | undefined {
  if (!message) return undefined;
  if (message.type === "updateRoute") return message.route;
  if (!message.url) return undefined;
  const params = new URLSearchParams();
  if (message.scanner) params.set(kScannerQueryParam, message.scanner);
  return scanRoute(scansDir, basename(message.url), params);
}

export function applyHostDisplayState(
  message: AppMessage,
  actions: Pick<StoreState, "setSingleFileMode">
): void {
  actions.setSingleFileMode(
    message.type === "updateState" || message.mode === "single-file"
  );
}

export const useWindowMessaging = (): void => {
  const navigate = useLoggingNavigate("useWindowMessaging");
  const store = useStoreApi();
  const scansDir = useAppConfig().scans.dir;

  useEventListener(
    getVscodeApi() ? window : null,
    "message",
    (event: MessageEvent<unknown>) => {
      if (!isAppMessage(event.data)) return;
      const message = event.data;
      const route = embeddedRoute(message, scansDir);
      applyHostDisplayState(message, store.getState());
      if (route) navigate(route, { replace: true });
    }
  );
};
