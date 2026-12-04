import { useEffect, useRef } from "react";

import { useLatestRef } from "./useLatestRef";

/**
 * Scrolls a list to its selected row once per selection.
 *
 * When `selectedKey` changes, `findIndex` locates the row and `reveal` is
 * called with its index; a key already revealed isn't looked up again. A
 * selection whose row isn't in the list yet (`findIndex` returns -1) is
 * retried on later renders, so a row that loads or passes a deferred filter
 * late still gets revealed. Rows arriving after that don't scroll the list
 * back to the selection. Fold anything that should reveal again (a new sort,
 * say) into the key.
 */
export function useRevealSelection(
  selectedKey: string | null | undefined,
  findIndex: () => number,
  reveal: (index: number) => void
): void {
  const revealRef = useLatestRef(reveal);
  const revealedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedKey) {
      revealedKey.current = null;
      return;
    }
    if (revealedKey.current === selectedKey) return;
    const index = findIndex();
    if (index < 0) return;
    revealedKey.current = selectedKey;
    revealRef.current(index);
  }, [selectedKey, findIndex, revealRef]);
}
