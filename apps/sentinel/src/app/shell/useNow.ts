import { useState } from "react";

import { useInterval } from "@tsmono/react/hooks";

export const useNow = (intervalMs: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useInterval(() => setNow(Date.now()), intervalMs);
  return now;
};
