import { useState } from "react";

/**
 * The deep link the outline has yet to select. It lives outside the outline,
 * which remounts each time it's shown: each new link selects its row once,
 * and one that arrives while the user has hidden the outline is stale by the
 * time it shows, so it's dropped.
 */
export function usePendingOutlineLink(
  linkedEventId: string | null | undefined,
  hiddenByUser: boolean
): {
  pendingLinkId: string | undefined;
  onLinkSelected: (id: string) => void;
} {
  const link = linkedEventId ?? null;
  const [seenLinkId, setSeenLinkId] = useState(link);
  const [handledLinkId, setHandledLinkId] = useState(
    hiddenByUser ? link : null
  );
  if (link !== seenLinkId) {
    setSeenLinkId(link);
    setHandledLinkId(hiddenByUser ? link : null);
  }
  return {
    pendingLinkId: link !== null && link !== handledLinkId ? link : undefined,
    onLinkSelected: setHandledLinkId,
  };
}
