// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createHashRouter, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  agentSession,
  CALL,
  calls,
  CONFIGURATION,
  DECISIONS,
  ENDED_CALLS,
  ENDPOINTS,
  EVAL_SESSION,
  IN_FLIGHT,
  MODEL_ROLES,
  MONITORS,
  NOW,
  ONE_TASK,
  ONE_TASK_SAMPLE,
  SAMPLE,
  sessionCall,
  SESSIONS,
  STATUS,
  TASKS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import { routes } from "../routes";

import { POLL_MS } from "./queries";

const BEFORE = "2026-06-01T08:00:00Z";
const AFTER = "2026-06-01T11:00:00Z";
const STARTED_AFTER = "2026-06-01T10:59:58Z";

// A request that waits until the test lets it go.
const held = () => {
  let release = (): void => undefined;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  return { waiting, release };
};

// One server, then the one that started in its place once `restart()` is
// called. Every route answers for the server running as the answer is sent,
// with `since` and each record marked as that server's.
const serve = () => {
  let restarted = false;
  const since = () => (restarted ? AFTER : BEFORE);
  const hold = new Map<string, Promise<void>>();
  const wait = async (route: string) => {
    const waiting = hold.get(route);
    hold.delete(route);
    await waiting;
  };
  server.use(
    http.get("*/api/status", async () => {
      await wait("status");
      return HttpResponse.json({
        ...STATUS,
        started: restarted ? STARTED_AFTER : STATUS.started,
      });
    }),
    http.get("*/api/configuration", () =>
      HttpResponse.json({
        ...CONFIGURATION,
        process: {
          ...CONFIGURATION.process,
          started: restarted ? STARTED_AFTER : STATUS.started,
        },
      })
    ),
    http.get("*/api/in-flight", () => HttpResponse.json(IN_FLIGHT)),
    http.get("*/api/decisions", () => HttpResponse.json(DECISIONS)),
    http.get("*/api/monitors", () => HttpResponse.json(MONITORS)),
    http.get("*/api/model-roles", () => HttpResponse.json(MODEL_ROLES)),
    http.get("*/api/endpoints", () => HttpResponse.json(ENDPOINTS)),
    http.get("*/api/calls", async () => {
      await wait("calls");
      return HttpResponse.json(
        calls("1h", {
          since: since(),
          counts: (i) =>
            i !== (restarted ? 11 : 10)
              ? {}
              : { calls: 7, reject: restarted ? 1 : 2 },
        })
      );
    }),
    http.get("*/api/sessions", async () => {
      await wait("sessions");
      return HttpResponse.json({ ...SESSIONS, since: since() });
    }),
    http.get("*/api/session", () =>
      HttpResponse.json({ ...EVAL_SESSION, since: since() })
    ),
    http.get("*/api/sample", () =>
      HttpResponse.json({ ...SAMPLE, since: since() })
    ),
    http.get("*/api/calls/recent", () =>
      HttpResponse.json({ ...ENDED_CALLS, since: since() })
    ),
    http.get("*/api/call", async () => {
      // What the server running as the request arrived answers, however
      // late the answer leaves.
      const after = restarted;
      await wait("call");
      return HttpResponse.json({
        ...CALL,
        since: after ? AFTER : BEFORE,
        call: sessionCall({
          number: 3,
          call_id: after ? "after-restart" : "before-restart",
        }),
      });
    }),
    http.get("*/api/tasks", () =>
      HttpResponse.json({ ...TASKS, since: since() })
    ),
    http.get("*/api/task", () =>
      HttpResponse.json({ ...ONE_TASK, since: since() })
    ),
    http.get("*/api/task/sample", () =>
      HttpResponse.json({ ...ONE_TASK_SAMPLE, since: since() })
    )
  );
  return {
    restart: () => {
      restarted = true;
    },
    /** Holds the next request of a route until the returned function is called. */
    holdNext: (route: string): (() => void) => {
      const { waiting, release } = held();
      hold.set(route, waiting);
      return release;
    },
  };
};

// The app at an address in the browser's own address bar, as it is served:
// the hash router, which a hand-typed address reaches with no word from the
// app.
const openAtHash = async (hash: string) => {
  window.location.hash = hash;
  const router = createHashRouter(routes);
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};
const typeAddress = async (hash: string) => {
  window.location.hash = hash;
  await settle();
};

const open = async (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const main = () => screen.getByRole("main");
const name = () => within(main()).getByRole("heading", { level: 2 });
// Which server's call is shown: both number it 3, so by the id in its hover.
const callId = () => name().getAttribute("title");
const unavailable = () => within(main()).queryByText(/is no longer available/);
// The rows of a session's samples, without the heading row.
const sampleRows = () =>
  Math.max(within(main()).queryAllByRole("row").length - 1, 0);
const columns = () =>
  within(main())
    .getAllByRole("columnheader")
    .map((header) => header.getAttribute("aria-sort"));
const rejectMarks = () =>
  [
    ...screen
      .getByRole("region", { name: "Calls" })
      .querySelectorAll('[data-lane="reject"] [data-count]'),
  ].map((mark) => mark.getAttribute("data-count"));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  stubLayout();
  // jsdom has no scrollTo, which a task's samples list calls as it mounts.
  Element.prototype.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a server that started again", () => {
  it("takes away a session's page, and its links, once a list refresh begun before it was opened answers from the new server", async () => {
    const the = serve();
    const router = await open("/sessions");
    const letTheListAnswer = the.holdNext("sessions");
    await advance(POLL_MS);
    await router.navigate("/sessions/3");
    await settle();
    expect(sampleRows()).toBe(2);

    the.restart();
    letTheListAnswer();
    await settle();

    expect(unavailable()).toBeTruthy();
    expect(sampleRows()).toBe(0);
  });

  it("shows the new server's call at a number the page was reading from the old one when it was left", async () => {
    const the = serve();
    const router = await open("/calls/3");
    expect(callId()).toBe("Call before-restart");
    const letTheOldReadAnswer = the.holdNext("call");
    await advance(POLL_MS);

    the.restart();
    await router.navigate("/calls");
    await settle();
    await router.navigate("/calls/3");
    await settle();
    expect(callId()).toBe("Call after-restart");

    letTheOldReadAnswer();
    await settle();
    await advance(POLL_MS);

    expect(callId()).toBe("Call after-restart");
    expect(unavailable()).toBeNull();
  });

  it("draws none of the old server's calls on coming back to Overview", async () => {
    const the = serve();
    const router = await open("/overview");
    expect(rejectMarks()).toEqual(["2"]);

    await router.navigate("/configuration");
    await settle();
    the.restart();
    await advance(POLL_MS);
    const letTheNewCallsAnswer = the.holdNext("calls");
    await router.navigate("/overview");
    await settle();
    expect(rejectMarks()).toEqual([]);

    letTheNewCallsAnswer();
    await settle();
    expect(rejectMarks()).toEqual(["1"]);
  });

  it("takes away a folder task's page and its open sample once the status is the new server's", async () => {
    const the = serve();
    await open("/tasks/file/1?sample=1");
    expect(within(main()).getByText("Make test_dates pass.")).toBeTruthy();

    the.restart();
    await advance(POLL_MS);

    expect(unavailable()).toBeTruthy();
    expect(within(main()).queryByText("Make test_dates pass.")).toBeNull();
  });

  it("loads a numbered page opened after the restart was seen, as an address pasted in does", async () => {
    const the = serve();
    const router = await open("/calls/3");
    the.restart();
    await advance(POLL_MS);
    expect(unavailable()).toBeTruthy();

    await router.navigate("/sessions/3");
    await settle();

    expect(unavailable()).toBeNull();
    expect(sampleRows()).toBe(2);
  });

  it("loads each numbered address typed in by hand after the restart was seen", async () => {
    const the = serve();
    await openAtHash("#/calls/3");
    expect(callId()).toBe("Call before-restart");
    the.restart();
    await advance(POLL_MS);
    expect(unavailable()).toBeTruthy();

    await typeAddress("#/sessions/3");
    expect(unavailable()).toBeNull();
    expect(sampleRows()).toBe(2);

    await typeAddress("#/calls/3");
    expect(unavailable()).toBeNull();
    expect(callId()).toBe("Call after-restart");
  });

  it("still has no record at a numbered page of the server before on coming back to it", async () => {
    const the = serve();
    const router = await open("/calls/3");
    await router.navigate("/calls");
    await settle();
    the.restart();
    await advance(POLL_MS);

    await router.navigate(-1);
    await settle();

    expect(unavailable()).toBeTruthy();
  });

  it("says Serving again on a page of the earlier server, whatever a later read of its address did", async () => {
    const the = serve();
    const router = await open("/calls/3");
    the.restart();
    await advance(POLL_MS);
    expect(unavailable()).toBeTruthy();

    server.use(http.get("*/api/call", () => HttpResponse.error()));
    await router.navigate("/calls/3");
    await advance(POLL_MS);
    await advance(POLL_MS);
    expect(screen.getByRole("status", { name: "Server" }).textContent).toBe(
      "Unreachable"
    );

    await router.navigate(-1);
    await advance(POLL_MS);

    expect(unavailable()).toBeTruthy();
    expect(screen.getByRole("status", { name: "Server" }).textContent).toBe(
      "Serving"
    );
  });

  it("keeps how a list was sorted", async () => {
    const the = serve();
    await open("/sessions");
    fireEvent.click(within(main()).getByRole("button", { name: "Name" }));
    await settle();
    const sorted = columns();
    expect(sorted).toContain("ascending");

    // The new server's own sessions, listed by it in the other order.
    server.use(
      http.get("*/api/sessions", () =>
        HttpResponse.json({
          ...SESSIONS,
          since: AFTER,
          total: 2,
          sessions: [
            agentSession({ number: 1, session: "ffff0001" }),
            agentSession({ number: 2, session: "aaaa0002" }),
          ],
        })
      )
    );
    the.restart();
    await advance(POLL_MS);

    expect(columns()).toEqual(sorted);
    const text = main().textContent;
    expect(text.indexOf("aaaa0002")).toBeGreaterThan(-1);
    expect(text.indexOf("aaaa0002")).toBeLessThan(text.indexOf("ffff0001"));
  });
});
