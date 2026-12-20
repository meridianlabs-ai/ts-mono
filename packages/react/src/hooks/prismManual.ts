import { isRecord } from "@tsmono/util";

// Must run before Prism loads, or Prism highlights untrusted content too.
// Listed in package.json `sideEffects` so bundlers keep this bare import.
const existing: unknown = Reflect.get(globalThis, "Prism");
// Replacing a host's Prism would orphan the languages registered on it.
if (isRecord(existing)) {
  existing.manual = true;
} else {
  Reflect.set(globalThis, "Prism", { manual: true });
}

export {};
