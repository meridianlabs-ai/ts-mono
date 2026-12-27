import { createContext, FC, ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

// Where in the footer the page in view says how many rows its grid has.
const SlotContext = createContext<HTMLElement | null>(null);

/** Gives the pages the footer's place for their count. */
export const PageCountSlot = SlotContext.Provider;

/**
 * What a page says of its grid in the footer: how many rows it has, and what
 * narrows them. Shown in the footer's left side, wherever in the page it is
 * rendered; nothing where there is no footer.
 */
export const PageCount: FC<{ children: ReactNode }> = ({ children }) => {
  const slot = useContext(SlotContext);
  return slot === null ? null : createPortal(children, slot);
};
