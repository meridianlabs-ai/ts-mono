import type { MouseEvent } from "react";

/**
 * After a mouse click, leaves focus on nothing, so Enter goes to the results
 * list instead of clicking the control again. Keyboard activation (Enter or
 * Space, `detail` 0) keeps focus on the control.
 */
export const releaseClickFocus = (e: MouseEvent<HTMLElement>): void => {
  if (e.detail > 0) e.currentTarget.blur();
};
