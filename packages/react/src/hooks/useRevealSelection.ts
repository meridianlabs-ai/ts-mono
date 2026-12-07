import { useEffect, useRef } from "react";

import { useLatestRef } from "./useLatestRef";
import { useUnmount } from "./useUnmount";

/**
 * Scrolls a list to its selected row once per selection.
 *
 * When `selectedKey` changes, the row whose `keyOf` matches it is found in
 * `rows` and `reveal` is called with its index. A selection whose row isn't
 * in `rows` yet is retried when `rows` changes, so a row that loads or passes
 * a deferred filter late still gets revealed. Rows changing after that don't
 * scroll the list back to the selection. Fold anything that should reveal
 * again (a new sort, say) into the key.
 */
export function useRevealSelection<T>(
  selectedKey: string | null | undefined,
  rows: readonly T[],
  keyOf: (row: T) => string | undefined,
  reveal: (index: number) => void
): void {
  const keyOfRef = useLatestRef(keyOf);
  const revealRef = useLatestRef(reveal);
  const revealedKey = useRef<string | null>(null);
  // StrictMode's simulated remount keeps refs but cancels a list's in-flight
  // scroll, so the remount has to reveal again.
  useUnmount(() => {
    revealedKey.current = null;
  });
  useEffect(() => {
    if (!selectedKey) {
      revealedKey.current = null;
      return;
    }
    if (revealedKey.current === selectedKey) return;
    const index = rows.findIndex(
      (row) => keyOfRef.current(row) === selectedKey
    );
    // Forget the last reveal on a miss too, so selecting it again reveals it.
    revealedKey.current = index < 0 ? null : selectedKey;
    if (index >= 0) revealRef.current(index);
  }, [selectedKey, rows, keyOfRef, revealRef]);
}
