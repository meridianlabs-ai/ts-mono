import { createContext, FC, ReactNode, useContext } from "react";

import type { SentinelUiApi } from "../api/api";

const ApiContext = createContext<SentinelUiApi | undefined>(undefined);

export const ApiProvider: FC<{ api: SentinelUiApi; children: ReactNode }> = ({
  api,
  children,
}) => <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;

export const useApi = (): SentinelUiApi => {
  const api = useContext(ApiContext);
  if (!api) {
    throw new Error("useApi must be used inside an <ApiProvider>.");
  }
  return api;
};
