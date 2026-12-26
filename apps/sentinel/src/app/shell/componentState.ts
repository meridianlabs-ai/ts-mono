import { useSyncExternalStore } from "react";

import type { ComponentStateHooks } from "@tsmono/react/state";

const keyOf = (id: string, prop: string): string => `${id}\n${prop}`;

/**
 * What lists and other shared components remember by key: a list's sort,
 * filters and scroll position, kept in memory. An app makes one, so it lasts
 * while the page is open and is gone on a reload.
 */
export const createComponentState = (): ComponentStateHooks => {
  const values = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  let version = 0;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const changed = (): void => {
    version++;
    for (const listener of listeners) listener();
  };

  const setValue = (id: string, prop: string, value: unknown): void => {
    const key = keyOf(id, prop);
    if (values.has(key) && values.get(key) === value) return;
    values.set(key, value);
    changed();
  };

  const removeValue = (id: string, prop: string): void => {
    if (values.delete(keyOf(id, prop))) changed();
  };

  const removeWhere = (matches: (key: string) => boolean): void => {
    let removed = false;
    for (const key of [...values.keys()]) {
      if (matches(key)) removed = values.delete(key) || removed;
    }
    if (removed) changed();
  };

  const removeAll = (id: string): void => {
    removeWhere((key) => key.startsWith(`${id}\n`));
  };

  const removeByPrefix = (id: string, prefix: string): void => {
    removeWhere((key) => key.startsWith(`${id}\n${prefix}`));
  };

  // Named here, not written inside the hook: the build's compiler moves a
  // function written there out of this one, away from `version`.
  const currentVersion = (): number => version;

  const useVersion = (): number =>
    useSyncExternalStore(subscribe, currentVersion);

  return {
    useValue: (id, prop, defaultValue) => {
      useVersion();
      const key = keyOf(id, prop);
      return values.has(key) ? values.get(key) : defaultValue;
    },
    useSetValue: () => setValue,
    useRemoveValue: () => removeValue,
    // Nothing in this app reads a component's whole state.
    useEntries: () => undefined,
    useRemoveAll: () => removeAll,
    useRemoveByPrefix: () => removeByPrefix,
  };
};
