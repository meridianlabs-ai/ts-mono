import { vi } from "vitest";

/** The width every observed element reports. */
export const OBSERVED_WIDTH = 1000;

/**
 * A ResizeObserver for jsdom, which has none and lays nothing out: it reports
 * each element at `OBSERVED_WIDTH` as soon as it is observed. Register per
 * test file with `vi.stubGlobal("ResizeObserver", ImmediateResizeObserver)`.
 */
export class ImmediateResizeObserver implements ResizeObserver {
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element) {
    const size = { inlineSize: OBSERVED_WIDTH, blockSize: 300 };
    this.callback(
      [
        {
          target,
          contentRect: new DOMRectReadOnly(0, 0, OBSERVED_WIDTH, 300),
          borderBoxSize: [size],
          contentBoxSize: [size],
          devicePixelContentBoxSize: [size],
        },
      ],
      this
    );
  }

  unobserve() {}
  disconnect() {}
}

/**
 * Gives every element a size, as jsdom lays nothing out and a list's grid
 * draws only the rows that fit the height it measures. Call per test, with
 * `vi.restoreAllMocks()` after it.
 */
export const stubLayout = (): void => {
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(
    OBSERVED_WIDTH
  );
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
};
