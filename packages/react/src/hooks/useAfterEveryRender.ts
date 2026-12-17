import { useEffect } from "react";

/**
 * Runs `callback` after every render commits. For re-checking the DOM against
 * state that any render can change, such as holding a scroll position while a
 * virtual list's rows load, recount and resize. An effect that can name what
 * it depends on should; this is for the one that cannot.
 */
export function useAfterEveryRender(callback: () => void): void {
  useEffect(() => {
    callback();
  });
}
