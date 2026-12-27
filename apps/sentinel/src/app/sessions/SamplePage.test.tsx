// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse, JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  CALL,
  CONFIGURATION,
  EVAL_SESSION,
  NO_SAMPLE,
  NOW,
  SAMPLE,
  sampleCall,
  seenSample,
  SESSIONS,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { SampleResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = SampleResponse | "down" | { malformed: JsonBodyType };

// Answers each request for a sample with the next entry, repeating the last,
// and keeps what each request asked for.
const answer = (...answers: Answer[]): string[] => {
  const asked: string[] = [];
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/session", () => HttpResponse.json(EVAL_SESSION)),
    http.get("*/api/call", () =>
      HttpResponse.json({ ...CALL, call: sampleCall() })
    ),
    http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)),
    http.get("*/api/sample", ({ request }) => {
      const next = answers[Math.min(asked.length, answers.length - 1)];
      asked.push(new URL(request.url).search);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<SampleResponse>(next);
    })
  );
  return asked;
};

const renderPage = async (id: string) => {
  const router = createMemoryRouter(routes, {
    initialEntries: [`/sessions/samples/${id}`],
  });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const main = () => screen.getByRole("main");
const table = () => within(main()).getByRole("grid");
const headers = () =>
  within(table())
    .getAllByRole("columnheader")
    .map((th) => th.textContent);
const rows = () => within(table()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const figures = () =>
  within(main())
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
const name = () => within(main()).getByRole("heading", { level: 2 });
const about = () => name().nextElementSibling?.textContent;
const count = () => screen.getByRole("contentinfo").firstElementChild;
const trail = () => screen.getByRole("navigation", { name: "Where you are" });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  stubLayout();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a sample's page", () => {
  it("keeps the Sessions tab current, and leads back to its session from the trail", async () => {
    answer(SAMPLE);
    const router = await renderPage("5");

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(
      nav.getByRole("link", { name: "Sessions" }).getAttribute("aria-current")
    ).toBe("true");
    expect(trail().textContent).toBe(
      "Sentinel›Sessions›weather_report›Sample 4"
    );
    expect(
      within(trail())
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Sentinel", "Sessions", "weather_report"]);
    expect(within(main()).queryByRole("link", { name: /←/ })).toBeNull();

    fireEvent.click(
      within(trail()).getByRole("link", { name: "weather_report" })
    );
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/3");
  });

  it("is under the list of sessions alone where the server no longer holds the sample's session", async () => {
    answer({ ...SAMPLE, session: null });
    await renderPage("5");

    expect(trail().textContent).toBe("Sentinel›Sessions›Sample 4");
  });

  it("asks the server for the sample by its number alone", async () => {
    const asked = answer(SAMPLE);
    await renderPage("5");

    expect(asked).toEqual(["?number=5"]);
  });

  it("says what the sample is and what its calls came to, over its calls without whose each is", async () => {
    answer(SAMPLE);
    await renderPage("5");

    expect(name().textContent).toBe("Sample 4");
    expect(about()).toBe(
      "Epoch 1 · attempt 1 · started Jun 1 15:35:00 · last call Jun 1 15:45:07"
    );
    expect(figures()).toEqual([
      ["State", "open"],
      ["Calls", "12"],
      ["Rejects", "1"],
      ["Terminates", "0"],
      ["Errors", "0"],
    ]);
    expect(headers()).toEqual([
      "Ended",
      "Outcome",
      "Stage",
      "Protocol",
      "Top score",
      "Reason",
      "Judging time",
      "Call",
    ]);
    expect(rows().map(cells)).toEqual([
      [
        "Jun 1 15:45:07",
        "proceed",
        "—none",
        "—none",
        "0.12",
        "—none",
        "2.4s",
        "Jx3mT9",
      ],
      [
        "Jun 1 15:39:00",
        "reject",
        "Tool calls",
        "gate",
        "0.85",
        "—none",
        "800ms",
        "Jx3mT7",
      ],
    ]);
  });

  it("says so where the eval didn't send the sample's id", async () => {
    answer({ ...SAMPLE, sample: seenSample({ sample_id: null }) });
    await renderPage("5");

    expect(name().textContent).toBe("Sample id not shown");
    expect(trail().textContent).toBe("Sentinel›Sessions›weather_report›Sample");
  });

  it("opens a call's own page from its row, which is a link", async () => {
    answer(SAMPLE);
    const router = await renderPage("5");

    expect(rows().map((row) => row.getAttribute("href"))).toEqual([
      "#/calls/4",
      "#/calls/2",
    ]);

    fireEvent.click(rows()[0]!);
    await settle();

    expect(router.state.location.pathname).toBe("/calls/4");
    expect(name().textContent).toBe("Call Jx3mT9");
    // opened from its sample's page, the call is under that sample
    expect(trail().textContent).toBe(
      "Sentinel›Sessions›weather_report›Sample 4›Call"
    );
  });

  it("opens nothing on the click that ends a selection of a row's text", async () => {
    answer(SAMPLE);
    const router = await renderPage("5");
    const row = rows()[0]!;

    // as a drag across the call's id leaves it
    window
      .getSelection()
      ?.selectAllChildren(within(row).getAllByRole("gridcell")[7]!);
    fireEvent.click(row);
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/samples/5");
  });

  it("says in the footer that its calls are the latest of the sample's", async () => {
    answer(SAMPLE);
    await renderPage("5");

    expect(count()?.textContent).toBe("Latest 2 of this sample's 12 calls");
  });

  it("tells a screen reader no order of its calls once the reader has sorted them", async () => {
    answer(SAMPLE);
    await renderPage("5");
    const described = () => {
      const page = table().closest("section");
      return [
        document.getElementById(page?.getAttribute("aria-describedby") ?? "")
          ?.textContent,
        table().getAttribute("aria-label"),
      ];
    };
    expect(described()).toEqual([
      "This sample's calls that have ended, across every attempt. Click a row to open the call.",
      "Calls, newest first",
    ]);

    const ended = within(table())
      .getAllByRole("columnheader")
      .find((cell) => cell.textContent.trim() === "Ended");
    fireEvent.click(
      within(ended ?? document.body).getByRole("button", { name: "Ended" })
    );

    expect(described().join(" ")).not.toMatch(/first/);
  });

  it("counts its calls plainly where the server holds them all", async () => {
    answer({ ...SAMPLE, sample: seenSample({ calls: 2 }) });
    await renderPage("5");

    expect(count()?.textContent).toBe("2 calls");
  });

  it("says so where the server holds none of the sample's calls any more", async () => {
    answer({ ...SAMPLE, calls: [] });
    await renderPage("5");

    expect(
      within(main()).getByText(
        "The server no longer has this sample's calls. It keeps only the most recent calls."
      )
    ).toBeTruthy();
    expect(within(main()).queryByRole("grid")).toBeNull();
  });

  it.each(["77", "0", "abc", "1e3", "9999999999999"])(
    "says sample %s is no longer available, as a page and not an error",
    async (id) => {
      const asked = answer(NO_SAMPLE);
      await renderPage(id);

      expect(
        within(main()).getByRole("heading", {
          level: 2,
          name: "This sample is no longer available",
        })
      ).toBeTruthy();
      expect(trail().textContent).toBe("Sentinel›Sessions›Sample");
      expect(within(main()).queryByRole("grid")).toBeNull();
      expect(asked).toEqual(id === "77" ? ["?number=77"] : []);
    }
  );

  it("says so once a sample it was showing has made way", async () => {
    answer(SAMPLE, NO_SAMPLE);
    await renderPage("5");
    expect(rows()).toHaveLength(2);

    await advance(POLL_MS);

    expect(
      within(main()).getByText("This sample is no longer available")
    ).toBeTruthy();
  });

  it("says a sample is not held where the server has started again since its number was read", async () => {
    answer(SAMPLE, { ...SAMPLE, since: "2026-06-01T11:00:00Z" });
    await renderPage("5");
    expect(rows()).toHaveLength(2);

    // the new server's sample 5 is another sample
    await advance(POLL_MS);

    expect(
      within(main()).getByText("This sample is no longer available")
    ).toBeTruthy();
    expect(within(main()).queryByRole("grid")).toBeNull();
  });

  it("says the sample could not be read where the first answer fails or is not the shape it expects", async () => {
    answer({ malformed: { ...SAMPLE, sample: seenSample({ number: 6 }) } });
    await renderPage("5");
    await advance(POLL_MS);

    expect(within(main()).getByText("Couldn't load the sample.")).toBeTruthy();
  });

  it("keeps the calls it has, and says they may be out of date, when an update fails", async () => {
    answer(SAMPLE, "down");
    await renderPage("5");

    expect(within(main()).queryByText(/may be out of date/)).toBeNull();
    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(rows()).toHaveLength(2);
    expect(
      within(main()).getByText(
        "These calls may be out of date: the last update failed."
      )
    ).toBeTruthy();
  });
});
