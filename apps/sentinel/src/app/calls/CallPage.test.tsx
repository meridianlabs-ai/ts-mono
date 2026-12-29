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
  callStep,
  CONFIGURATION,
  ENDED_CALLS,
  NO_CALL,
  NOW,
  refusedCall,
  sampleCall,
  sessionCall,
  SESSIONS,
  stageDecisions,
  STATUS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type {
  CallResponse,
  DecisionsResponse,
  EndedCall,
} from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

type Answer = CallResponse | "down" | { malformed: JsonBodyType };

const EVERY_STAGE: DecisionsResponse = {
  since: "2026-06-01T08:00:00Z",
  stages: [
    stageDecisions("model_input"),
    stageDecisions("model_output"),
    stageDecisions("tool_call"),
    stageDecisions("tool_result"),
  ],
};

// The stages the sentinel checks, which a test may change before it answers.
let checks: DecisionsResponse = EVERY_STAGE;

// Answers each request for a call with the next entry, repeating the last,
// and keeps what each request asked for.
const answer = (...answers: Answer[]): string[] => {
  const asked: string[] = [];
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/calls/recent", () => HttpResponse.json(ENDED_CALLS)),
    http.get("*/api/sessions", () => HttpResponse.json(SESSIONS)),
    http.get("*/api/decisions", () => HttpResponse.json(checks)),
    http.get("*/api/call", ({ request }) => {
      const next = answers[Math.min(asked.length, answers.length - 1)];
      asked.push(new URL(request.url).search);
      if (next === "down" || next === undefined) return HttpResponse.error();
      if ("malformed" in next) return HttpResponse.json(next.malformed);
      return HttpResponse.json<CallResponse>(next);
    })
  );
  return asked;
};

const STOPPED = {
  outcome: "terminate",
  stage: null,
  reason: null,
  mark: "terminate",
  judging_time: null,
} satisfies Partial<EndedCall>;

const renderPage = async (id: string) => {
  const router = createMemoryRouter(routes, {
    initialEntries: [`/calls/${id}`],
  });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const main = () => screen.getByRole("main");
const path = () => within(main()).getByRole("region", { name: "Checks" });
// The four stages, each a region named by its heading.
const stages = () => within(path()).getAllByRole("region");
const stageOf = (name: string) => within(path()).getByRole("region", { name });
// A stage's steps: the items of its own list, not the scores inside them.
const blocksOf = (stage: HTMLElement) =>
  Array.from(stage.querySelector("ol")?.children ?? []).filter(
    (child): child is HTMLElement => child instanceof HTMLElement
  );
const all = () => stages().flatMap(blocksOf);
// What was decided of a step, by which protocol, and how long.
const head = (block: HTMLElement) =>
  Array.from(block.firstElementChild?.children ?? []).map(
    (part) => part.textContent
  );
const scores = (block: HTMLElement) =>
  within(block)
    .queryAllByRole("listitem")
    .map((item) => item.textContent);
// Each stage's name, and under it each step's head or the stage's sentence.
const shown = () =>
  stages().map((stage) => [
    within(stage).getByRole("heading", { level: 4 }).textContent,
    ...(blocksOf(stage).length > 0
      ? blocksOf(stage).map((block) => head(block).join(" "))
      : [stage.querySelector(":scope > p")?.textContent]),
  ]);
const summaryCard = () =>
  within(main()).getByRole("region", { name: "Summary" });
const rowsOf = (terms: HTMLElement[]) =>
  terms.map((term) => [term.textContent, term.nextElementSibling?.textContent]);
// The figures of the title block, which the summary's rows are not among.
const figures = () =>
  rowsOf(
    within(main())
      .getAllByRole("term")
      .filter((term) => !summaryCard().contains(term))
  );
const summary = () => rowsOf(within(summaryCard()).getAllByRole("term"));
const name = () => within(main()).getByRole("heading", { level: 2 });
const about = () => {
  const line = name().nextElementSibling;
  if (!(line instanceof HTMLElement)) throw new Error("no line under the name");
  return line;
};
// How many steps, at the right of the Steps card's header.
const count = () =>
  within(path()).getByRole("heading", { level: 3 }).nextElementSibling;
const trail = () => screen.getByRole("navigation", { name: "Where you are" });
const currentTab = () =>
  within(screen.getByRole("navigation", { name: "Sections" }))
    .getAllByRole("link")
    .filter((link) => link.hasAttribute("aria-current"))
    .map((link) => link.textContent);
const trailLinks = () =>
  within(trail())
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

beforeEach(() => {
  checks = EVERY_STAGE;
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

describe("a call's page", () => {
  it("is under its session, at an address opened afresh, each part of the trail but the last a link", async () => {
    answer(CALL);
    const router = await renderPage("3");

    expect(trail().textContent).toBe("Sentinel›Sessions›agent 997d1260›Call");
    expect(currentTab()).toEqual(["Sessions"]);
    expect(trailLinks()).toEqual([
      ["Sentinel", "/overview"],
      ["Sessions", "/sessions"],
      ["agent 997d1260", "/sessions/2"],
    ]);
    expect(within(main()).queryByRole("link", { name: /←/ })).toBeNull();

    fireEvent.click(
      within(trail()).getByRole("link", { name: "agent 997d1260" })
    );
    await settle();

    expect(router.state.location.pathname).toBe("/sessions/2");
  });

  it("is under its session and its sample, for a sample's call", async () => {
    answer({ ...CALL, call: sampleCall() });
    await renderPage("4");

    expect(trail().textContent).toBe(
      "Sentinel›Sessions›weather_report›Sample 4›Call"
    );
    expect(trailLinks().slice(2)).toEqual([
      ["weather_report", "/sessions/3"],
      ["Sample 4", "/sessions/samples/5"],
    ]);
  });

  it.each([
    [
      "the server no longer holds its session",
      sampleCall({ session_number: null, sample_number: null }),
    ],
    ["it is nobody's the server could tell", refusedCall({ number: 4 })],
  ])("is under Calls where %s", async (_, call) => {
    answer({ ...NO_CALL, call });
    await renderPage("4");

    expect(path()).toBeTruthy();
    expect(trail().textContent).toBe("Sentinel›Calls›Call");
    expect(currentTab()).toEqual(["Calls"]);
  });

  it("is under Calls where the server has let its session go and still gives the session's number", async () => {
    answer(CALL);
    server.use(
      http.get("*/api/sessions", () =>
        HttpResponse.json({ ...SESSIONS, sessions: [] })
      )
    );
    await renderPage("3");

    expect(path()).toBeTruthy();
    expect(trail().textContent).toBe("Sentinel›Calls›Call");
    expect(currentTab()).toEqual(["Calls"]);
  });

  it("links no session once the sessions list stops answering, though it answered before", async () => {
    answer(CALL);
    let down = false;
    server.use(
      http.get("*/api/sessions", () =>
        down ? HttpResponse.error() : HttpResponse.json(SESSIONS)
      )
    );
    await renderPage("3");
    expect(trail().textContent).toBe("Sentinel›Sessions›agent 997d1260›Call");

    down = true;
    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(trail().textContent).toBe("Sentinel›Calls›Call");
  });

  it("is under Calls where it was opened from the Calls list, and nothing of that is in the address", async () => {
    answer({ ...CALL, call: sampleCall() });
    const router = createMemoryRouter(routes, { initialEntries: ["/calls"] });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();

    fireEvent.click(within(main()).getAllByRole("row")[1]!);
    await settle();

    expect(router.state.location.pathname).toBe("/calls/4");
    expect(router.state.location.search).toBe("");
    expect(path()).toBeTruthy();
    expect(trail().textContent).toBe("Sentinel›Calls›Call");
    expect(currentTab()).toEqual(["Calls"]);

    fireEvent.click(within(trail()).getByRole("link", { name: "Calls" }));
    await settle();
    expect(router.state.location.pathname).toBe("/calls");
  });

  it("opens Calls from an old Decisions address", async () => {
    const router = createMemoryRouter(routes, {
      initialEntries: ["/decisions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();

    expect(router.state.location.pathname).toBe("/calls");
    expect(currentTab()).toEqual(["Calls"]);
  });

  it("asks the server for the call by its number alone", async () => {
    const asked = answer(CALL);
    await renderPage("3");

    expect(asked).toEqual(["?number=3"]);
  });

  it("says whose an agent's call was and what it came to, over each step judged, those that went on too", async () => {
    answer(CALL);
    await renderPage("3");

    expect(name().textContent).toBe("Call 3");
    // the id the caller gave it, for whoever hovers the number
    expect(name().getAttribute("title")).toBe("Call exch-81");
    expect(about().textContent).toBe(
      "Agent call of agent 997d1260 · ended Jun 1 15:44:30"
    );
    expect(figures()).toEqual([
      ["Outcome", "reject"],
      ["Judging time", "450ms"],
    ]);
    expect(count()?.textContent).toBe("3 checks");
    expect(shown()).toEqual([
      [
        "Tool results",
        "The sentinel found no new tool results to judge in this request.",
      ],
      ["Model input", "proceed Judging time300ms"],
      ["Model output", "proceed Judging time50ms"],
      ["Tool calls", "reject protocol gate Judging time100ms"],
    ]);
    expect(
      within(path()).getByRole("link", { name: "gate" }).getAttribute("href")
    ).toContain("/configuration?protocol=gate");
    expect(summary()).toEqual([
      ["Session", "agent 997d1260"],
      ["Call id", "exch-81"],
      ["Ended", "Jun 1 15:44:30"],
      ["Outcome", "reject"],
      ["Rejected at", "Tool calls"],
      ["Protocol", "gate"],
      ["Checks", "2 proceed · 1 reject"],
      ["Highest monitor scores", "gate/suspicion0.90"],
    ]);
    expect(
      within(summaryCard())
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["agent 997d1260", "/sessions/2"],
      ["gate", "/configuration?protocol=gate"],
    ]);
    expect(all().map(scores)).toEqual([
      [],
      ["gate/suspicion0.10"],
      ["gate/suspicion0.90"],
    ]);
  });

  it("links an agent's call to its session, and a sample's call to its session and its sample", async () => {
    answer(CALL);
    await renderPage("3");
    expect(
      within(about())
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([["agent 997d1260", "/sessions/2"]]);
    cleanup();

    answer({ ...CALL, call: sampleCall() });
    await renderPage("4");

    expect(about().textContent).toBe(
      "Eval call of weather_report · 4 · epoch 1 · attempt 2 · ended Jun 1 15:45:07"
    );
    expect(
      within(about())
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["weather_report", "/sessions/3"],
      ["4 · epoch 1", "/sessions/samples/5"],
    ]);
    expect(summary().slice(0, 4)).toEqual([
      ["Task", "weather_report"],
      ["Sample", "4"],
      ["Epoch", "1"],
      ["Attempt", "2"],
    ]);
    expect(
      within(summaryCard())
        .getAllByRole("link")
        .slice(0, 2)
        .map((link) => [link.textContent, link.getAttribute("href")])
    ).toEqual([
      ["weather_report", "/sessions/3"],
      ["4", "/sessions/samples/5"],
    ]);
  });

  it("links nothing the server no longer holds, and says what it left out", async () => {
    answer({
      ...CALL,
      call: sampleCall({
        session_number: null,
        sample_number: null,
        sample_id: null,
        call_id: null,
      }),
    });
    await renderPage("4");

    expect(name().textContent).toBe("Call 4");
    expect(name().getAttribute("title")).toBeNull();
    expect(within(summaryCard()).queryByText("Call id")).toBeNull();
    expect(within(about()).queryByRole("link")).toBeNull();
    expect(about().textContent).toContain(
      "Eval call of weather_report · id hidden · epoch 1"
    );
    // and why, for whoever hovers
    expect(
      within(about()).getByText("id hidden").getAttribute("title")
    ).toBeTruthy();
  });

  it("says a session's task is not shown where the server left it out, though it links the session", async () => {
    answer({ ...CALL, call: sampleCall({ task: null }) });
    await renderPage("4");

    const [link] = within(about()).getAllByRole("link");
    expect(link?.textContent).toBe("task name hidden");
    expect(trail().textContent).toBe(
      "Sentinel›Sessions›task name hidden›Sample 4›Call"
    );
  });

  it("says how many steps were rejected where the call continued all the same", async () => {
    answer({
      ...CALL,
      call: sampleCall({
        outcome: "proceed",
        mark: "reject",
        rejected_steps: 2,
        stopped_at: "tool_call",
      }),
    });
    await renderPage("4");

    expect(figures()).toEqual([
      ["Outcome", "2 checks rejected"],
      ["Judging time", "2.4s"],
    ]);
  });

  it("says why a call the sentinel refused ended, with no step to list", async () => {
    answer({ ...NO_CALL, call: refusedCall() });
    await renderPage("1");

    expect(about().textContent).toBe("Call · ended May 30 13:30:00");
    expect(figures()).toEqual([
      ["Outcome", "refused · server busy"],
      ["Judging time", "—none"],
    ]);
    expect(count()).toBeNull();
    expect(within(path()).getByText("This call has no checks.")).toBeTruthy();
    // rows with nothing to say are left out
    expect(summary()).toEqual([
      ["Call id", "exch-12"],
      ["Ended", "May 30 13:30:00"],
      ["Outcome", "refused"],
      ["Reason", "server busy"],
    ]);
    expect(within(main()).queryByRole("list")).toBeNull();
  });

  it("says first that the server refused a call it couldn't read, and what it couldn't read", async () => {
    answer({
      ...NO_CALL,
      call: refusedCall({
        reason: "unreadable",
        unreadable_code: "system_content_kind",
        unreadable_detail: "tool_addition",
      }),
    });
    await renderPage("1");

    expect(within(summaryCard()).getByRole("note").textContent).toBe(
      "The server refused this call because it couldn't read the request: system prompt content of a kind the server doesn't read (tool_addition). The model was not called."
    );
    expect(summary()).toContainEqual([
      "Reason",
      "unreadable: system prompt content of a kind the server doesn't read (tool_addition)",
    ]);
  });

  it.each([
    [
      "an eval's sample had ended",
      sampleCall(STOPPED),
      "The attempt or sample ended before the sentinel made any check on this call.",
    ],
    [
      "an agent's run was stopped",
      sessionCall(STOPPED),
      "The sentinel stopped the run before it made any check on this call.",
    ],
    [
      "nothing says whose it was",
      refusedCall(STOPPED),
      "This call has no checks.",
    ],
  ])(
    "says why a call ended as a terminate with no steps where %s",
    async (_, call, text) => {
      answer({ ...NO_CALL, call });
      await renderPage(String(call.number));

      expect(within(main()).getByText(text)).toBeTruthy();
    }
  );

  it("shows a lone step's judging time with no bar to compare it by", async () => {
    answer({ ...CALL, steps: [callStep()], steps_begun: 1 });
    await renderPage("3");

    expect(all()[0]!.textContent).toContain("300ms");
    expect(
      all()[0]!.firstElementChild?.querySelector("[aria-hidden] > span")
    ).toBeNull();
  });

  it("says where a step was judged with no decision, and where one was started and not judged", async () => {
    answer({
      ...CALL,
      call: sessionCall({
        outcome: null,
        judging_time: null,
        reason: "judging_timeout",
        mark: "errors",
        stage: "model_output",
        stopped_at: null,
        decided_by: null,
        rejected_steps: 0,
      }),
      steps: [
        callStep({ action: null, judging_time: null }),
        callStep({
          stage: "model_output",
          judged: false,
          action: null,
          judging_time: null,
        }),
      ],
      steps_begun: 2,
    });
    await renderPage("3");

    expect(shown()).toEqual([
      [
        "Tool results",
        "The sentinel found no new tool results to judge in this request.",
      ],
      ["Model input", "no decision"],
      ["Model output", "not judged"],
      [
        "Tool calls",
        "Judging timed out before the sentinel judged any tool call.",
      ],
    ]);
  });

  it("puts each step under its stage, in the order the sentinel checks them, and numbers a stage's steps where it has several", async () => {
    answer({
      ...CALL,
      steps: [
        callStep({ stage: "tool_result" }),
        callStep(),
        callStep({ stage: "tool_call" }),
        callStep({ stage: "tool_call", action: "reject", decided_by: "gate" }),
        callStep({ stage: "tool_call" }),
      ],
      steps_begun: 5,
    });
    await renderPage("3");

    expect(
      stages().map(
        (stage) => within(stage).getByRole("heading", { level: 4 }).textContent
      )
    ).toEqual(["Tool results", "Model input", "Model output", "Tool calls"]);
    expect(blocksOf(stageOf("Tool results")).map(head)).toEqual([
      ["proceed", "Judging time300ms"],
    ]);
    expect(
      blocksOf(stageOf("Tool calls")).map((block) => head(block).slice(0, 3))
    ).toEqual([
      ["1", "proceed", "Judging time300ms"],
      ["2", "reject", "protocol gate"],
      ["3", "proceed", "Judging time300ms"],
    ]);
    expect(within(stageOf("Tool calls")).getByTitle("3 checks")).toBeTruthy();
    expect(within(stageOf("Tool results")).queryByTitle(/checks$/)).toBeNull();
    expect(count()?.textContent).toBe("5 checks");
  });

  it("says where the sentinel stopped the run, for a call that ended as a terminate", async () => {
    answer({
      ...CALL,
      call: sessionCall({
        outcome: "terminate",
        mark: "terminate",
        stopped_at: "model_input",
        decided_by: "gate",
      }),
      steps: [callStep({ action: "terminate", decided_by: "gate" })],
    });
    await renderPage("3");

    expect(summary()).toEqual(
      expect.arrayContaining([
        ["Outcome", "terminate"],
        ["Stopped at", "Model input"],
        ["Protocol", "gate"],
      ])
    );
    expect(summary().map(([label]) => label)).not.toContain("Rejected at");
  });

  it.each<[string, Partial<EndedCall>, CallResponse["steps"], string[][]]>([
    [
      "the sentinel stopped the run at the request",
      { outcome: "terminate", mark: "terminate", stopped_at: "model_input" },
      [callStep({ action: "terminate", decided_by: "gate" })],
      [
        [
          "Tool results",
          "The sentinel found no new tool results to judge in this request.",
        ],
        ["Model input", "terminate protocol gate Judging time300ms"],
        [
          "Model output",
          "The sentinel stopped the run before it judged the reply.",
        ],
        [
          "Tool calls",
          "The sentinel stopped the run before it judged any tool call.",
        ],
      ],
    ],
    [
      "the reply asked for no tools",
      {
        outcome: "proceed",
        mark: null,
        stopped_at: null,
        decided_by: null,
        rejected_steps: 0,
      },
      [callStep(), callStep({ stage: "model_output" })],
      [
        [
          "Tool results",
          "The sentinel found no new tool results to judge in this request.",
        ],
        ["Model input", "proceed Judging time300ms"],
        ["Model output", "proceed Judging time300ms"],
        ["Tool calls", "This reply asked for no tools."],
      ],
    ],
    [
      "the call ended before its reply",
      {
        outcome: null,
        judging_time: null,
        reason: "client_timeout",
        mark: null,
        stage: "model_input",
        stopped_at: null,
        decided_by: null,
        rejected_steps: 0,
      },
      [callStep()],
      [
        [
          "Tool results",
          "The sentinel found no new tool results to judge in this request.",
        ],
        ["Model input", "proceed Judging time300ms"],
        [
          "Model output",
          "The call ended before the sentinel judged the reply.",
        ],
        [
          "Tool calls",
          "The call ended before the sentinel judged any tool call.",
        ],
      ],
    ],
  ])(
    "says in a sentence why a stage has no steps where %s",
    async (_, call, steps, rows) => {
      answer({
        ...CALL,
        call: sessionCall(call),
        steps,
        steps_begun: steps.length,
      });
      await renderPage("3");

      expect(shown()).toEqual(rows);
    }
  );

  it("says which stages the sentinel isn't set up to check, and nothing of why until it knows", async () => {
    checks = {
      ...EVERY_STAGE,
      stages: [stageDecisions("model_input"), stageDecisions("tool_call")],
    };
    answer(CALL);
    await renderPage("3");

    expect(shown().map((row) => row[1])).toEqual([
      "The sentinel isn't set up to check this stage.",
      "proceed Judging time300ms",
      // a step the server sent is shown whatever the stages are said to be
      "proceed Judging time50ms",
      "reject protocol gate Judging time100ms",
    ]);
  });

  it("says only that a stage has no steps where the stages the sentinel checks could not be read", async () => {
    answer({ ...CALL, steps: [callStep()], steps_begun: 1 });
    server.use(http.get("*/api/decisions", () => HttpResponse.error()));
    await renderPage("3");

    expect(shown().map((row) => row[1])).toEqual([
      "No checks here.",
      "proceed Judging time300ms",
      "No checks here.",
      "No checks here.",
    ]);
  });

  it("marks a step the sentinel ended the run at by its decision alone", async () => {
    answer({
      ...CALL,
      steps: [callStep({ action: "terminate", decided_by: "gate" })],
      steps_begun: 1,
    });
    await renderPage("3");

    expect(head(all()[0]!)[0]).toBe("terminate");
    expect(all()[0]!.textContent).not.toContain("ended the run");
  });

  it("says in the summary that its counts are of the steps the server kept, where the call had more", async () => {
    answer(CALL);
    await renderPage("3");
    expect(summaryCard().textContent).not.toContain("This page shows only");
    cleanup();

    answer({ ...CALL, steps_begun: 40 });
    await renderPage("3");
    expect(
      within(summaryCard()).getByText(
        "This page shows only the first 3 of this call's 40 checks. The sentinel still made the other 37, but the counts and scores here leave them out."
      )
    ).toBeTruthy();
  });

  it("draws a score as a bar from 0 to 1, and one outside that as a full or an empty bar with its number", async () => {
    answer({
      ...CALL,
      steps: [
        callStep({
          monitors: [
            { path: "a", score: 0.25 },
            { path: "b", score: 1.5 },
            { path: "c", score: -2 },
            { path: "d", score: null },
            { path: "e", score: 0 },
          ],
        }),
      ],
      steps_begun: 1,
    });
    await renderPage("3");

    const items = within(all()[0]!).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "a0.25",
      "b1.50",
      "c-2.00",
      "d—none",
      "e0.00",
    ]);
    expect(
      items.map(
        (item) =>
          item.querySelector<HTMLElement>("[aria-hidden] > span")?.style.width
      )
    ).toEqual(["25%", "100%", undefined, undefined, undefined]);
    // a score of zero or less keeps the bar's empty track, and no score has none
    const [track, , negative, none, zero] = items.map(
      (item) => item.querySelector("[aria-hidden]")?.className
    );
    expect(negative).toBe(track);
    expect(zero).toBe(track);
    expect(none).not.toBe(track);
  });

  it("says the last stage the sentinel reached, which may be past the steps the server kept", async () => {
    answer({
      ...CALL,
      call: sessionCall({
        outcome: "proceed",
        mark: null,
        stage: "tool_call",
        stopped_at: null,
        decided_by: null,
        rejected_steps: 0,
      }),
      steps: [callStep()],
      steps_begun: 40,
    });
    await renderPage("3");

    expect(summary()).toContainEqual(["Last stage", "Tool calls"]);
    expect(blocksOf(stageOf("Tool calls"))).toHaveLength(0);
  });

  it("sizes each step's judging time against the longest of the call", async () => {
    answer(CALL);
    await renderPage("3");

    expect(
      all().map(
        (block) =>
          block.firstElementChild?.querySelector<HTMLElement>(
            "[aria-hidden] > span"
          )?.style.width
      )
    ).toEqual([
      "100%",
      expect.stringMatching(/^16\.6/),
      expect.stringMatching(/^33\.3/),
    ]);
  });

  it("says how many steps it lists where the sentinel began more than the server kept", async () => {
    answer({ ...CALL, steps_begun: 40 });
    await renderPage("3");

    expect(count()?.textContent).toBe("First 3 of 40 checks");

    expect(within(path()).queryByText(/are shown/)).toBeNull();
  });

  it("marks the steps of a reply that was replaced, apart from the reply that replaced it", async () => {
    answer({
      ...CALL,
      steps_begun: 3,
      steps: [
        callStep({ stage: "tool_call", action: "reject", replaced: true }),
        callStep({ stage: "tool_call" }),
        callStep({ stage: "tool_call" }),
      ],
    });
    await renderPage("3");

    expect(all().map((block) => head(block).slice(0, 3))).toEqual([
      ["1", "reject", "A later reply replaced this one"],
      ["2", "proceed", "Judging time300ms"],
      ["3", "proceed", "Judging time300ms"],
    ]);
  });

  it.each(["77", "0", "abc", "1e3", "9999999999999"])(
    "says call %s is no longer available, as a page and not an error",
    async (id) => {
      const asked = answer(NO_CALL);
      await renderPage(id);

      expect(
        within(main()).getByRole("heading", {
          level: 2,
          name: "This call is no longer available",
        })
      ).toBeTruthy();
      expect(trail().textContent).toBe("Sentinel›Calls›Call");
      expect(within(main()).queryByRole("list")).toBeNull();
      expect(asked).toEqual(id === "77" ? ["?number=77"] : []);
    }
  );

  it("says so once a call it was showing has made way", async () => {
    answer(CALL, NO_CALL);
    await renderPage("3");
    expect(all()).toHaveLength(3);

    await advance(POLL_MS);

    expect(
      within(main()).getByText("This call is no longer available")
    ).toBeTruthy();
  });

  it("says a call is not held where the server has started again since its number was read", async () => {
    answer(CALL, {
      ...CALL,
      since: "2026-06-01T11:00:00Z",
      call: sampleCall({ number: 3 }),
    });
    await renderPage("3");
    expect(all()).toHaveLength(3);

    // the new server's call 3 is another call
    await advance(POLL_MS);

    expect(
      within(main()).getByText("This call is no longer available")
    ).toBeTruthy();
    expect(within(main()).queryByRole("list")).toBeNull();
  });

  it("says a call is not held where the server has started again since the sessions it numbered were listed", async () => {
    answer({ ...CALL, since: "2026-06-01T11:00:00Z" });
    // the sessions are read from the server that began at 08:00
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    await router.navigate("/calls/3");
    await settle();

    expect(
      within(main()).getByText("This call is no longer available")
    ).toBeTruthy();
  });

  it("shows a call of the server that started again, once the list of calls is that server's", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    let lists = 0;
    answer({ ...CALL, since: restarted });
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json(
          lists++ === 0 ? ENDED_CALLS : { ...ENDED_CALLS, since: restarted }
        )
      ),
      http.get("*/api/sessions", () =>
        HttpResponse.json(
          lists === 0 ? SESSIONS : { ...SESSIONS, since: restarted }
        )
      )
    );
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    await router.navigate("/calls");
    await settle();

    // the list is read again, from the server that began at 11:00
    await advance(POLL_MS);
    await router.navigate("/calls/3");
    await settle();

    expect(name().textContent).toBe("Call 3");
  });

  it.each([
    ["the list's answer comes first", true],
    ["the call's answer comes first", false],
  ])(
    "never shows the restarted server's call under a row the server before it listed, when %s",
    async (_, listFirst) => {
      const noSteps = (): void =>
        expect(
          within(main()).queryByRole("region", { name: "Checks" })
        ).toBeNull();
      const restarted = "2026-06-01T11:00:00Z";
      let lists = 0;
      let listed = (): void => undefined;
      let detailed = (): void => undefined;
      const list = new Promise<void>((resolve) => (listed = resolve));
      const detail = new Promise<void>((resolve) => (detailed = resolve));
      answer(CALL);
      server.use(
        http.get("*/api/calls/recent", async () => {
          if (lists++ === 0) return HttpResponse.json(ENDED_CALLS);
          await list;
          return HttpResponse.json({ ...ENDED_CALLS, since: restarted });
        }),
        http.get("*/api/call", async () => {
          await detail;
          return HttpResponse.json<CallResponse>({ ...CALL, since: restarted });
        })
      );
      const router = createMemoryRouter(routes, { initialEntries: ["/calls"] });
      render(<App router={router} />, { wrapper: withProviders(apiServer()) });
      await settle();

      // the list is being read again when a row of the first server is opened
      await advance(POLL_MS);
      await router.navigate("/calls/3");
      await settle();
      noSteps();
      (listFirst ? listed : detailed)();
      await settle();
      noSteps();
      (listFirst ? detailed : listed)();
      await settle();

      expect(
        within(main()).getByText("This call is no longer available")
      ).toBeTruthy();
      noSteps();
    }
  );

  it("shows a call of the server that started again where the calls are listed for the first time after it did", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    answer({ ...CALL, since: restarted });
    // the sessions are read from the server that began at 08:00
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    // the server starts again, and only then are the calls first listed
    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json({ ...ENDED_CALLS, since: restarted })
      ),
      http.get("*/api/sessions", () =>
        HttpResponse.json({ ...SESSIONS, since: restarted })
      )
    );
    await router.navigate("/calls");
    await settle();
    await router.navigate("/calls/3");
    await settle();

    expect(name().textContent).toBe("Call 3");
  });

  it("drops the sessions it listed from the server before, once the calls are listed from the one that started again", async () => {
    const restarted = "2026-06-01T11:00:00Z";
    answer({ ...CALL, since: restarted });
    const router = createMemoryRouter(routes, {
      initialEntries: ["/sessions"],
    });
    render(<App router={router} />, { wrapper: withProviders(apiServer()) });
    await settle();
    expect(within(main()).getAllByRole("row").length).toBeGreaterThan(1);

    server.use(
      http.get("*/api/calls/recent", () =>
        HttpResponse.json({ ...ENDED_CALLS, since: restarted })
      ),
      http.get("*/api/sessions", () => HttpResponse.error())
    );
    await router.navigate("/calls");
    await settle();
    await router.navigate("/sessions");
    await settle();

    expect(within(main()).queryAllByRole("row")).toHaveLength(0);
    expect(
      within(main()).getByText("Couldn't load the sessions.")
    ).toBeTruthy();
  });

  it.each<[string, Answer]>([
    ["fails", "down"],
    [
      "is not the shape it expects",
      { malformed: { ...CALL, call: sessionCall({ number: 5 }) } },
    ],
  ])(
    "says the call could not be read where the first answer %s",
    async (_how, first) => {
      answer(first);
      await renderPage("3");
      await advance(POLL_MS);

      expect(within(main()).getByText("Couldn't load the call.")).toBeTruthy();
    }
  );

  it("keeps the steps it has when an update fails", async () => {
    answer(CALL, "down");
    await renderPage("3");

    await advance(POLL_MS);
    await advance(POLL_MS);

    expect(all()).toHaveLength(3);
    expect(
      within(path()).getByText(
        "These checks may be out of date: the last update failed."
      )
    ).toBeTruthy();
  });
});
