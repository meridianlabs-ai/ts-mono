import { FC, ReactNode } from "react";

import { SampleLoadController } from "./SampleLoadController";

/** Applies per-view UI resets below the route-derived selection provider. */
export const LoaderMounts: FC<{ children: ReactNode }> = ({ children }) => (
  <>
    <SampleLoadController />
    {children}
  </>
);
