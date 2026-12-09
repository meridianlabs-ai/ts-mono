// One hop can land on another hidden event: an approver's or monitor's own
// call pairs its approval with a tool that the enclosing sentinel span hides,
// and a nested monitor's step with a host the outer span hides. Follow the
// redirects until an event has none (the first map wins at each hop); the
// seen set guards against a cycle.
export const followRedirects = (
  eventId: string,
  redirects: readonly ReadonlyMap<string, string>[]
): string => {
  const seen = new Set<string>();
  let id = eventId;
  while (!seen.has(id)) {
    seen.add(id);
    const next = redirects.find((m) => m.has(id))?.get(id);
    if (next === undefined) return id;
    id = next;
  }
  return id;
};
