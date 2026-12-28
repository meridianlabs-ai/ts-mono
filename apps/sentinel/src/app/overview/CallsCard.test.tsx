// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  calls,
  CONFIGURATION,
  DECISIONS,
  ENDPOINTS,
  IN_FLIGHT,
  MODEL_ROLES,
  MONITORS,
  NOW,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, OBSERVED_WIDTH } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { CallsResponse, CallsWindow } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

import { isCallsWindow, Series } from "./calls";

type Reply =
  CallsResponse | "down" | "hang" | "malformed" | Promise<CallsResponse>;

// Answers each calls request with `reply` for the window asked for, and counts
// the requests of each route.
const serve = (
  reply: (window: CallsWindow, request: number) => Reply = (window) =>
    calls(window)
) => {
  const asked: string[] = [];
  let inFlight = 0;
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/in-flight", () => {
      inFlight++;
      return HttpResponse.json(IN_FLIGHT);
    }),
    http.get("*/api/calls", async ({ request }) => {
      const window = new URL(request.url).searchParams.get("window") ?? "";
      asked.push(window);
      if (!isCallsWindow(window)) throw new Error(`asked for ${window}`);
      const next = reply(window, asked.length);
      if (next === "hang") return new Promise<never>(() => undefined);
      if (next === "down") return HttpResponse.error();
      if (next === "malformed") return HttpResponse.json({ calls: "many" });
      return HttpResponse.json(await next);
    })
  );
  return { asked, inFlight: () => inFlight };
};

const renderOverview = async () => {
  const router = createMemoryRouter(routes, { initialEntries: ["/overview"] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
};

const card = () => screen.getByRole("region", { name: "Calls" });
const inCard = () => within(card());
const chart = () => inCard().getByRole("img");
const slider = () => inCard().getByRole("slider", { name: "Time bucket" });
const bucketCount = () => Number(slider().getAttribute("aria-valuemax"));
const readout = () => slider().getAttribute("aria-valuetext");
const legend = (series: Series) =>
  inCard().getByRole("button", { name: `Show only ${series}` });
const windowButton = (window: CallsWindow) =>
  within(inCard().getByRole("group", { name: "Window" })).getByRole("button", {
    name: window,
  });
const marks = (series: Series) => [
  ...card().querySelectorAll<SVGGElement>(
    `[data-lane="${series}"] [data-count]`
  ),
];
const lineBuckets = () =>
  Number(card().querySelector("[data-line]")?.getAttribute("data-line") ?? 0);
const strip = () => card().querySelector("[data-strip=judging]");
const judgingValues = () =>
  [...card().querySelectorAll("[data-judging-value]")].map(
    (value) => value.textContent
  );
// Each drawn run of the line, as the buckets it spans and where it starts.
const runs = (percentile: "p50" | "p95") =>
  [
    ...card().querySelectorAll<SVGPathElement>(
      `[data-judging=${percentile}] [data-buckets]`
    ),
  ].map((run) => [run.dataset.start, Number(run.dataset.buckets)]);
// The buckets counted only in part that a line's faint marks are drawn for.
const partialJudging = (percentile: "p50" | "p95") =>
  [
    ...card().querySelectorAll<SVGPathElement>(
      `[data-judging=${percentile}] [data-partial]`
    ),
  ].map((mark) => mark.dataset.partial);
// The x of each point of a path, in order.
const xs = (element: Element | null | undefined) =>
  [...(element?.getAttribute("d") ?? "").matchAll(/[ML]([-\d.]+),/g)].map(
    (match) => Number(match[1])
  );
const footer = () => within(screen.getByRole("contentinfo"));
const chip = () => footer().getByRole("status", { name: "Server" }).textContent;
const mutedCounts = () => card().querySelectorAll("[data-muted]").length;
const hoverBucket = (index: number) =>
  fireEvent.pointerMove(slider(), {
    pointerType: "mouse",
    clientX: ((index + 0.5) * OBSERVED_WIDTH) / bucketCount(),
  });

// 12:00 UTC is 17:30 in the tests' zone (UTC+5:30); see setup-tz.ts.
const BUSY = calls("1h", {
  counts: (i) =>
    i === 10
      ? { calls: 7, reject: 2 }
      : i === 20
        ? { calls: 4, terminate: 1, errors: 1 }
        : i === 30
          ? { calls: 3, reject: 1 }
          : { calls: 3 },
});

const judged = (p50: number, p95: number, count = 2) => ({
  calls: count + 1,
  judged: count,
  judging_p50: p50,
  judging_p95: p95,
});

// Judged calls in buckets 0-9, none in 10-14, one in 15 alone, none in
// 16-19, then judged calls to the end, the current bucket among them.
const JUDGED = calls("1h", {
  counts: (i) =>
    i < 10
      ? judged(0.5, 2)
      : i === 15
        ? judged(0.8, 2.8, 1)
        : i >= 20
          ? judged(0.4, i === 59 ? 1 : 1.5)
          : { calls: 3 },
  judging: { p50: 0.45, p95: 2.1 },
});
const at = (index: number) => JUDGED.buckets[index]?.start;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the window", () => {
  it("starts at an hour", async () => {
    const { asked } = serve();
    await renderOverview();
    expect(asked).toEqual(["1h"]);
    expect(windowButton("1h").getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["15m", 60],
    ["6h", 72],
    ["24h", 96],
  ] as const)("asks for %s and draws its %i buckets", async (window, count) => {
    const { asked } = serve();
    await renderOverview();
    fireEvent.click(windowButton(window));
    await settle();
    expect(asked).toEqual(["1h", window]);
    expect(windowButton(window).getAttribute("aria-pressed")).toBe("true");
    expect(bucketCount()).toBe(count);
  });

  it("keeps the last window's chart, muted, until the new one answers, and leaves the in-flight strip alone", async () => {
    let release: (body: CallsResponse) => void = () => undefined;
    const pending = new Promise<CallsResponse>(
      (resolve) => (release = resolve)
    );
    const { inFlight } = serve((window) =>
      window === "24h" ? pending : calls(window)
    );
    await renderOverview();
    const before = inFlight();

    expect(mutedCounts()).toBe(0);
    fireEvent.click(windowButton("24h"));
    await settle();
    expect(bucketCount()).toBe(60);
    expect(card().getAttribute("aria-busy")).toBe("true");
    // The total, the three legend counts, the two judging times and the
    // failed calls under the chart are the last window's.
    expect(mutedCounts()).toBe(7);
    expect(inFlight()).toBe(before);

    release(calls("24h"));
    await settle();
    expect(bucketCount()).toBe(96);
    expect(card().getAttribute("aria-busy")).toBe("false");
    expect(mutedCounts()).toBe(0);
  });
});

describe("the header", () => {
  it("gives the window's calls and each series' count", async () => {
    serve(() => BUSY);
    await renderOverview();
    expect(inCard().getByRole("heading", { name: "Calls" })).toBeTruthy();
    expect(inCard().getByText("185")).toBeTruthy();
    expect(legend("terminate").textContent).toBe("terminate 1");
    expect(legend("reject").textContent).toBe("reject 3");
    expect(legend("errors").textContent).toBe("errors 1");
    expect(
      inCard().getByRole("button", {
        name: "Show only reject",
        description: "3",
      })
    ).toBeTruthy();
  });

  it("isolates a series and restores all on a second click", async () => {
    serve(() => BUSY);
    await renderOverview();
    const pressed = () =>
      (["terminate", "reject", "errors"] as const).map(
        (series) => legend(series).getAttribute("aria-pressed") === "true"
      );
    expect(pressed()).toEqual([false, false, false]);

    fireEvent.click(legend("reject"));
    expect(pressed()).toEqual([false, true, false]);
    expect(legend("reject").getAttribute("aria-describedby")).toBeTruthy();
    expect(marks("reject")).toHaveLength(2);
    expect(marks("terminate")).toHaveLength(0);
    expect(marks("errors")).toHaveLength(0);

    fireEvent.click(legend("terminate"));
    expect(pressed()).toEqual([true, false, false]);
    expect(marks("terminate")).toHaveLength(1);

    fireEvent.click(legend("terminate"));
    expect(pressed()).toEqual([false, false, false]);
    expect(marks("errors")).toHaveLength(1);
  });
});

describe("the chart", () => {
  it.each([
    ["15m buckets of 15 seconds", "15m", 5, "30 / min", "15"],
    ["1h buckets of a minute", "1h", 5, "6 / min", "3"],
    ["24h buckets of 15 minutes", "24h", 30, "3 / min", "1.5"],
  ] as const)(
    "scales %s to calls per minute",
    async (_, window, perBucket, top, mid) => {
      serve((asked) => calls(asked, { counts: () => ({ calls: perBucket }) }));
      await renderOverview();
      fireEvent.click(windowButton(window));
      await settle();
      expect(inCard().getByText(top)).toBeTruthy();
      expect(inCard().getByText(mid)).toBeTruthy();
    }
  );

  it("puts each mark in its lane, at its bucket", async () => {
    serve(() => BUSY);
    await renderOverview();
    const at = (index: number) => BUSY.buckets[index]?.start;
    expect(
      marks("reject").map((mark) => [mark.dataset.start, mark.dataset.count])
    ).toEqual([
      [at(10), "2"],
      [at(30), "1"],
    ]);
    expect(marks("terminate").map((mark) => mark.dataset.start)).toEqual([
      at(20),
    ]);
    expect(marks("errors").map((mark) => mark.dataset.start)).toEqual([at(20)]);
  });

  it("draws each lane's mark in its own shape, and every reject at one size", async () => {
    serve(() => BUSY);
    await renderOverview();
    const shapes = (series: Series) =>
      marks(series).map((mark) =>
        [...mark.querySelectorAll("rect, circle, path")].map((shape) => [
          shape.tagName,
          shape.getAttribute("r"),
        ])
      );

    expect(shapes("reject")).toEqual([
      [["circle", "3.5"]],
      [["circle", "3.5"]],
    ]);
    expect(shapes("terminate")).toEqual([[["rect", null]]]);
    expect(shapes("errors")).toEqual([[["path", null]]]);
  });

  it("says what the window holds in its text alternative", async () => {
    serve(() => BUSY);
    await renderOverview();
    expect(chart().getAttribute("aria-label")).toBe(
      "Calls over the last hour: 185 calls, 1 terminate, 3 rejects, 1 error. Peak 7 per minute at 16:41. No calls judged."
    );
  });

  it("labels the x-axis in local time", async () => {
    serve(() => BUSY);
    await renderOverview();
    const labels = [...card().querySelectorAll("[data-strip] text")].map(
      (text) => text.textContent
    );
    expect(labels).toEqual(["16:45", "17:00", "17:15", "17:30"]);
  });

  it("draws a window with no calls as a line at zero with empty lanes", async () => {
    serve();
    await renderOverview();
    expect(lineBuckets()).toBe(59);
    for (const series of ["terminate", "reject", "errors"] as const) {
      expect(marks(series)).toHaveLength(0);
    }
    expect(chart().getAttribute("aria-label")).toMatch(
      /^Calls over the last hour: 0 calls, 0 terminates, 0 rejects, 0 errors\. No calls judged\.$/
    );
  });

  it("draws the time before counting began as no data, not as zero", async () => {
    // Counting began 20 minutes and 10 seconds into the hour.
    serve(() =>
      calls("1h", {
        since: "2026-06-01T11:21:10Z",
        counts: (i) => (i >= 20 ? { calls: 2 } : {}),
      })
    );
    await renderOverview();
    expect(card().querySelector("[data-region=before]")).toBeTruthy();
    expect(
      inCard().getByText("No data before the server started at 16:51")
    ).toBeTruthy();
    // Buckets 0-19 are before it, 20 holds it, 59 is current.
    expect(lineBuckets()).toBe(38);
    // The line starts where the hatching ends, 10s into bucket 20.
    const bucketWidth = OBSERVED_WIDTH / 60;
    expect(xs(card().querySelector("[data-line]"))[0]).toBeCloseTo(
      (20 + 10 / 60) * bucketWidth
    );

    hoverBucket(5);
    expect(readout()).toBe("16:36–16:37, No data: counting began at 16:51:10");
    hoverBucket(20);
    expect(readout()).toBe("16:51–16:52, 2 calls, Counted from 16:51:10");
    expect(chart().getAttribute("aria-label")).toMatch(
      /Counting began at 16:51; there is no data before it\.$/
    );
  });

  it("draws only no data and the current bucket when counting began inside it", async () => {
    serve(() =>
      calls("1h", {
        since: "2026-06-01T12:00:20Z",
        counts: (i) => (i === 59 ? { calls: 1 } : {}),
      })
    );
    await renderOverview();
    expect(card().querySelector("[data-line]")).toBeNull();
    expect(card().querySelector("[data-region=before]")).toBeTruthy();
    hoverBucket(58);
    expect(readout()).toBe("17:29–17:30, No data: counting began at 17:30:20");
    hoverBucket(59);
    expect(readout()).toBe("17:30–17:31, 1 call so far, In progress");
  });

  it("counts a bucket that starts as counting began as whole", async () => {
    serve(() => calls("1h", { since: "2026-06-01T11:21:00Z" }));
    await renderOverview();
    // Buckets 0-19 end by then; 20-58 are whole.
    expect(lineBuckets()).toBe(39);
    hoverBucket(20);
    expect(readout()).toBe("16:51–16:52, 0 calls");
    hoverBucket(19);
    expect(readout()).toBe("16:50–16:51, No data: counting began at 16:51:00");
  });

  it("leaves the current bucket's count out of the line, and says it is counted so far", async () => {
    serve(() =>
      calls("1h", {
        counts: (i) => ({ calls: i === 59 ? 1 : 6 }),
      })
    );
    await renderOverview();
    expect(lineBuckets()).toBe(59);
    // The line is held flat across it to the right edge, with no empty column.
    const points = xs(card().querySelector("[data-line]"));
    expect(points.at(-1)).toBeCloseTo(OBSERVED_WIDTH);
    expect(card().querySelector("[data-region=current]")).toBeNull();
    // The partial bucket's 1 call doesn't set the scale or the line.
    expect(inCard().getByText("8 / min")).toBeTruthy();
    hoverBucket(59);
    expect(readout()).toBe("17:30–17:31, 1 call so far, In progress");
  });
});

describe("reading a bucket", () => {
  it("shows the hovered bucket's time, calls and marks", async () => {
    serve(() => BUSY);
    await renderOverview();
    hoverBucket(10);
    expect(readout()).toBe("16:41–16:42, 7 calls, 2 rejects");
    expect(inCard().getByText("16:41–16:42")).toBeTruthy();
    expect(inCard().getByText("2 rejects")).toBeTruthy();

    hoverBucket(20);
    expect(readout()).toBe("16:51–16:52, 4 calls, 1 terminate, 1 error");

    fireEvent.pointerLeave(slider(), { pointerType: "mouse" });
    expect(inCard().queryByText("16:51–16:52")).toBeNull();
  });

  it("keeps reading the same bucket when a poll moves the window on, and clears once it leaves", async () => {
    serve((_, request) =>
      calls("1h", {
        now: NOW + (request - 1) * 60_000,
        counts: () => ({ calls: 3 }),
      })
    );
    await renderOverview();
    hoverBucket(10);
    expect(readout()).toBe("16:41–16:42, 3 calls");
    await advance(POLL_MS);
    expect(readout()).toBe("16:41–16:42, 3 calls");
    expect(slider().getAttribute("aria-valuenow")).toBe("10");

    hoverBucket(0);
    expect(readout()).toBe("16:32–16:33, 3 calls");
    await advance(POLL_MS);
    expect(inCard().queryByText("16:32–16:33")).toBeNull();
    expect(readout()).toBe("Use the arrow keys to read each time bucket");
  });

  it("leaves an isolated-out series out of the readout", async () => {
    serve(() => BUSY);
    await renderOverview();
    fireEvent.click(legend("errors"));
    hoverBucket(20);
    expect(readout()).toBe("16:51–16:52, 4 calls, 1 error");
  });

  it("moves between buckets with the arrow keys", async () => {
    serve(() => BUSY);
    await renderOverview();
    fireEvent.focus(slider());
    expect(slider().getAttribute("aria-valuenow")).toBe("60");
    expect(readout()).toBe("17:30–17:31, 3 calls so far, In progress");

    fireEvent.keyDown(slider(), { key: "ArrowLeft" });
    expect(readout()).toBe("17:29–17:30, 3 calls");
    fireEvent.keyDown(slider(), { key: "Home" });
    expect(slider().getAttribute("aria-valuenow")).toBe("1");
    expect(readout()).toBe("16:31–16:32, 3 calls");
    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(slider(), { key: "ArrowRight" });
    }
    expect(readout()).toBe("16:41–16:42, 7 calls, 2 rejects");
    fireEvent.keyDown(slider(), { key: "End" });
    expect(slider().getAttribute("aria-valuenow")).toBe("60");

    fireEvent.keyDown(slider(), { key: "Escape" });
    expect(inCard().queryByText("17:30–17:31")).toBeNull();
  });

  it("moves a tenth of the window at a time with PageUp and PageDown", async () => {
    serve(() => BUSY);
    await renderOverview();
    const now = () => slider().getAttribute("aria-valuenow");
    fireEvent.focus(slider());

    fireEvent.keyDown(slider(), { key: "PageDown" });
    expect(now()).toBe("54");
    fireEvent.keyDown(slider(), { key: "PageUp" });
    expect(now()).toBe("60");
    fireEvent.keyDown(slider(), { key: "PageUp" });
    expect(now()).toBe("60");

    fireEvent.keyDown(slider(), { key: "Home" });
    fireEvent.keyDown(slider(), { key: "PageUp" });
    expect(now()).toBe("7");
    expect(readout()).toMatch(/^16:37–16:38, /);
    fireEvent.keyDown(slider(), { key: "PageDown" });
    fireEvent.keyDown(slider(), { key: "PageDown" });
    expect(now()).toBe("1");
  });
});

describe("refreshing", () => {
  it("polls the chosen window", async () => {
    const { asked } = serve();
    await renderOverview();
    await advance(POLL_MS);
    expect(asked).toEqual(["1h", "1h"]);
  });

  it("shows placeholders while the first answer is awaited", async () => {
    serve(() => "hang");
    await renderOverview();
    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(chart().getAttribute("aria-label")).toBe("Calls: loading.");
    expect(legend("reject").textContent).toBe("reject ");
  });

  it("keeps the last chart, marked out of date, when a poll fails", async () => {
    serve((_, request) => (request === 1 ? BUSY : "down"));
    await renderOverview();
    await advance(POLL_MS);
    expect(bucketCount()).toBe(60);
    expect(legend("reject").textContent).toBe("reject 3");
    expect(
      inCard().getByText(
        "These counts may be out of date: the last update failed."
      )
    ).toBeTruthy();
    // one failed read of the card's doesn't turn the chip: the card says it
    expect(chip()).toBe("Serving");
  });

  it.each([
    ["fails", "down"],
    ["is the wrong shape", "malformed"],
  ] as const)(
    "shows dashes and no chart when the first answer %s",
    async (_, reply) => {
      serve(() => reply);
      await renderOverview();
      expect(card().getAttribute("aria-busy")).toBe("false");
      expect(legend("reject").textContent).toBe("reject —unknown");
      expect(judgingValues()).toEqual(["—unknown", "—unknown"]);
      expect(chart().getAttribute("aria-label")).toBe("Calls: no data.");
      expect(inCard().queryByRole("slider")).toBeNull();
      // one failed read of the card's doesn't turn the chip: the card says it
      expect(chip()).toBe("Serving");
    }
  );
});

describe("the judging-time strip", () => {
  it("gives the window's p50 and p95 in its legend and text alternative", async () => {
    serve(() => JUDGED);
    await renderOverview();
    expect(inCard().getByText("Judging time")).toBeTruthy();
    expect(judgingValues()).toEqual(["450ms", "2.1s"]);
    expect(chart().getAttribute("aria-label")).toMatch(
      /Judging time of 101 judged calls: p50 450ms, p95 2\.1s\.$/
    );
  });

  it("says none, and draws no lines, when no call was judged", async () => {
    serve(() => BUSY);
    await renderOverview();
    expect(judgingValues()).toEqual(["none", "none"]);
    expect(runs("p50")).toEqual([]);
    expect(runs("p95")).toEqual([]);
    expect(partialJudging("p50")).toEqual([]);
  });

  it("draws nothing where no call was judged, and keeps a bucket alone between gaps", async () => {
    serve(() => JUDGED);
    await renderOverview();
    const want = [
      [at(0), 10],
      [at(15), 1],
      [at(20), 39],
    ];
    expect(runs("p50")).toEqual(want);
    expect(runs("p95")).toEqual(want);
  });

  it("draws each run's p50 as a line under a band that reaches its p95", async () => {
    serve(() => JUDGED);
    await renderOverview();
    const mark = (percentile: string) =>
      card().querySelector(
        `[data-judging=${percentile}] [data-start="${at(20)}"]`
      );
    const line = mark("p50")?.getAttribute("d") ?? "";
    const band = mark("p95")?.getAttribute("d") ?? "";
    // One open line; one closed shape, out along the p95 and back along the
    // p50, so twice the line's points, ending where the line starts.
    expect(line).toMatch(/^M[^MZ]+$/);
    expect(band).toMatch(/^M[^MZ]+ Z$/);
    const points = (d: string) => d.match(/[ML][^ML Z]+/g) ?? [];
    expect(points(band)).toHaveLength(2 * points(line).length);
    expect(points(band).at(-1)?.slice(1)).toBe(points(line)[0]?.slice(1));
  });

  it("draws a bucket alone as a dot at its p50 with a tick up to its p95", async () => {
    serve(() => JUDGED);
    await renderOverview();
    const lone = (percentile: string) =>
      card().querySelector(
        `[data-judging=${percentile}] [data-start="${at(15)}"]`
      );
    const dot = lone("p50");
    const tick = lone("p95");
    expect(dot?.tagName).toBe("circle");
    const centre = (15.5 * OBSERVED_WIDTH) / 60;
    expect(Number(dot?.getAttribute("cx"))).toBeCloseTo(centre);
    // The tick is upright at the dot, from it up to a higher point.
    const [from, to] = (tick?.getAttribute("d") ?? "")
      .split(" ")
      .map((point) => point.slice(1).split(",").map(Number));
    expect(from?.[0]).toBeCloseTo(centre);
    expect(to?.[0]).toBeCloseTo(centre);
    expect(from?.[1]).toBeCloseTo(Number(dot?.getAttribute("cy")));
    expect(to?.[1]).toBeLessThan(from?.[1] ?? NaN);
  });

  it("puts each bucket at the same x as the chart does", async () => {
    serve(() => JUDGED);
    await renderOverview();
    // The chart's line starts at bucket 0's left edge, then each bucket's
    // centre; the strip's last run starts at bucket 20.
    const chartXs = xs(card().querySelector("[data-line]"));
    const runXs = xs(
      card().querySelector(`[data-judging=p50] [data-start="${at(20)}"]`)
    );
    const bucketWidth = OBSERVED_WIDTH / 60;
    expect(runXs[0]).toBeCloseTo(20 * bucketWidth);
    expect(runXs[1]).toBeCloseTo(20.5 * bucketWidth);
    expect(runXs[1]).toBeCloseTo(chartXs[21] ?? NaN);
    expect(runXs.at(-2)).toBeCloseTo(chartXs.at(-2) ?? NaN);
  });

  it("tops its axis at a round time above the slowest p95 drawn", async () => {
    serve(() => JUDGED);
    await renderOverview();
    // The lone bucket's 2.8s p95 is the slowest.
    expect(inCard().getByText("3s", { exact: true })).toBeTruthy();
  });

  it("draws the current bucket apart from the lines, and nothing before counting began", async () => {
    serve(() =>
      calls("1h", {
        since: "2026-06-01T11:21:10Z",
        counts: (i) => (i >= 18 ? judged(0.5, 2) : {}),
      })
    );
    await renderOverview();
    // Buckets 18-19 are before counting began and 20 holds its start, so the
    // lines start at 21 and end at 58; the bucket counting began in and the
    // current one are each drawn alone.
    expect(runs("p50")).toEqual([[calls("1h").buckets[21]?.start, 38]]);
    expect(partialJudging("p50")).toEqual(["started", "current"]);
    expect(partialJudging("p95")).toEqual(["started", "current"]);
    expect(strip()?.querySelector("[data-region=before]")).toBeTruthy();
    hoverBucket(20);
    expect(readout()).toBe(
      "16:51–16:52, 3 calls, 2 judged: p50 500ms, p95 2.0s, Counted from 16:51:10"
    );
  });

  it("adds a bucket's judging time to the readout when it has judged calls", async () => {
    serve(() => JUDGED);
    await renderOverview();
    hoverBucket(15);
    expect(readout()).toBe(
      "16:46–16:47, 2 calls, 1 judged: p50 800ms, p95 2.8s"
    );
    hoverBucket(12);
    expect(readout()).toBe("16:43–16:44, 3 calls");
    hoverBucket(59);
    expect(readout()).toBe(
      "17:30–17:31, 3 calls so far, 2 judged: p50 400ms, p95 1.0s, In progress"
    );
  });

  it("is left alone when a series is shown alone", async () => {
    serve(() => JUDGED);
    await renderOverview();
    fireEvent.click(legend("reject"));
    expect(runs("p50")).toHaveLength(3);
    expect(judgingValues()).toEqual(["450ms", "2.1s"]);
    hoverBucket(15);
    expect(readout()).toBe(
      "16:46–16:47, 2 calls, 1 judged: p50 800ms, p95 2.8s"
    );
  });

  it("keeps the last window's strip, muted, until the new one answers", async () => {
    let release: (body: CallsResponse) => void = () => undefined;
    const pending = new Promise<CallsResponse>(
      (resolve) => (release = resolve)
    );
    serve((window) => (window === "24h" ? pending : JUDGED));
    await renderOverview();
    fireEvent.click(windowButton("24h"));
    await settle();
    expect(runs("p50")).toHaveLength(3);
    expect(judgingValues()).toEqual(["450ms", "2.1s"]);
    expect(
      card().querySelectorAll("[data-judging-value][data-muted]")
    ).toHaveLength(2);

    release(calls("24h"));
    await settle();
    expect(runs("p50")).toEqual([]);
    expect(judgingValues()).toEqual(["none", "none"]);
  });
});

describe("the calls that were not judged", () => {
  const group = (name: RegExp) =>
    screen.getByRole("heading", { level: 3, name }).parentElement;
  const rows = (name: RegExp) =>
    within(screen.getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((item) => Array.from(item.children, (part) => part.textContent));

  it("says that no call failed where none did", async () => {
    serve();
    await renderOverview();

    expect(group(/No failed calls/)?.hasAttribute("data-failing")).toBe(false);
    expect(screen.queryByRole("list", { name: /failed/ })).toBeNull();
  });

  it("counts the failed calls by why, with each one's share of all calls, apart from those that ended elsewhere", async () => {
    serve((window) => ({
      ...calls(window, {
        counts: (index) => (index === 0 ? { calls: 161, errors: 91 } : {}),
      }),
      not_judged: [
        {
          reason: "unreadable",
          unreadable_code: "system_content_kind",
          count: 90,
          failure: true,
        },
        { reason: "busy", unreadable_code: null, count: 1, failure: true },
        {
          reason: "provider_error",
          unreadable_code: null,
          count: 4,
          failure: false,
        },
      ],
    }));
    await renderOverview();

    expect(
      group(/91 of 161 calls failed \(57%\)/)?.hasAttribute("data-failing")
    ).toBe(true);
    expect(rows(/calls failed/)).toEqual([
      [
        "unreadable: system prompt content of a kind the server doesn't read",
        "90",
        "56%",
      ],
      ["server busy", "1", "<1%"],
    ]);
    expect(
      group(/4 ended for a reason outside the server/)?.hasAttribute(
        "data-failing"
      )
    ).toBe(false);
    expect(rows(/outside the server/)).toEqual([["provider error", "4", "2%"]]);
  });
});
