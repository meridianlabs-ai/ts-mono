import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";

import { useLatestRef } from "./useLatestRef";

/**
 * Keeps the search param `key` in step with an app-owned `value`, so the
 * address bar is always a link that reproduces it.
 *
 * When a navigation brings a param other than `value` (an opened link,
 * Back/Forward), `adopt` receives it and returns the value the app keeps,
 * which replaces the param if they differ. Otherwise `value` is written to
 * the param, replacing the history entry; `undefined` removes the param.
 *
 * The write builds on the last rendered search params, so a navigation or
 * another param write that the router hasn't rendered yet is overwritten.
 */
export function useSearchParamSync(
  key: string,
  value: string | undefined,
  adopt: (param: string) => string | undefined
): void {
  const [searchParams, setSearchParams] = useSearchParams();
  const locationKey = useLocation().key;
  const param = searchParams.get(key);
  const adoptRef = useLatestRef(adopt);
  const setSearchParamsRef = useLatestRef(setSearchParams);
  const lastSeen = useRef<
    | { locationKey: string; param: string | null; value: string | undefined }
    | undefined
  >(undefined);
  // The param of a write the router hasn't rendered yet, so that its landing
  // isn't mistaken for a link to adopt.
  const pendingWrite = useRef<{ param: string | null } | undefined>(undefined);

  useEffect(() => {
    const last = lastSeen.current;
    // StrictMode re-runs the effect with this render's stale `value`; acting
    // on it again would replace the URL twice more before it settles.
    if (
      last &&
      last.locationKey === locationKey &&
      last.param === param &&
      last.value === value
    ) {
      return;
    }
    lastSeen.current = { locationKey, param, value };

    // The next location change either is the write or superseded it.
    const isEcho = pendingWrite.current?.param === param;
    if (last?.locationKey !== locationKey) pendingWrite.current = undefined;
    const isIncoming = param !== null && param !== last?.param && !isEcho;
    // Checked on every location change, so a navigation that carried a stale
    // param past an unrendered write still gets corrected.
    const target =
      isIncoming && param !== value ? adoptRef.current(param) : value;
    if ((param ?? undefined) === target) return;
    pendingWrite.current = { param: target ?? null };
    setSearchParamsRef.current(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (target === undefined) next.delete(key);
        else next.set(key, target);
        return next;
      },
      { replace: true }
    );
  }, [key, locationKey, param, value, adoptRef, setSearchParamsRef]);
}
