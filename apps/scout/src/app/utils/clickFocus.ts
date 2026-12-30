import type { MouseEvent } from "react";

/**
 * After a mouse click, leaves focus on nothing, so Enter doesn't click the
 * control again and goes to the page's own keys, such as the results list's.
 * Keyboard activation (Enter or Space, `detail` 0) keeps focus on the control.
 */
export const releaseClickFocus = (e: MouseEvent<HTMLElement>): void => {
  if (e.detail > 0) e.currentTarget.blur();
};
