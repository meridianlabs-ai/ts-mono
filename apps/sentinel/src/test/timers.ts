import { act } from "@testing-library/react";
import { vi } from "vitest";

// Timers are fake and do not follow real time, so every wait is explicit.
// MSW answers over a few real event-loop turns, which fake timers do not
// run, so those turns are yielded with the clock held still; the answer then
// lands at an exact fake time. React needs the clock to move by 1ms to render.
const realSetTimeout = setTimeout;

export const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await act(async () => {
      await new Promise((resolve) => realSetTimeout(resolve, 0));
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  await act(() => vi.advanceTimersByTimeAsync(1));
};

export const advance = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await settle();
};
