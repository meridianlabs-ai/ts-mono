import { createContext, useContext } from "react";

/** Whether the footer's Live / Paused control is on Live. */
export const LiveContext = createContext(true);

export const useLive = (): boolean => useContext(LiveContext);
