import type { ReactNode } from "react";

import { useStaticBundle } from "../api/useStaticBundle";
import { LoggingNavigate } from "../debugging/navigationDebugging";

/** Renders a backend-only page, or in a static bundle sends the viewer to
 *  the index, which picks transcripts or scans. */
export const StaticBundleGate = ({
  children,
}: {
  children: ReactNode;
}): ReactNode =>
  useStaticBundle() ? (
    <LoggingNavigate to="/" replace reason="unavailable in static bundle" />
  ) : (
    children
  );
