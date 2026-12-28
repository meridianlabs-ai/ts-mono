// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiServer } from "../../api/api-server";
import { App } from "../../App";
import {
  CONFIGURATION,
  EVAL_SAMPLE_WITHOUT_DETAILS,
  NO_TASK,
  NO_TASK_SAMPLE,
  NOW,
  ONE_EVAL_TASK,
  ONE_TASK,
  ONE_TASK_SAMPLE,
  STATUS,
  TASKS,
} from "../../test/fixtures";
import { withProviders } from "../../test/providers";
import { ImmediateResizeObserver, stubLayout } from "../../test/resize";
import { server } from "../../test/setup-msw";
import { advance, settle } from "../../test/timers";
import type { TaskResponse, TaskSampleResponse } from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

interface Answers {
  // Anything, as the server may send a task the page can't read.
  tasks?: JsonBodyType;
  task?: TaskResponse;
  sample?: TaskSampleResponse;
  evalTask?: TaskResponse;
  evalSample?: TaskSampleResponse;
}

// How many times each route was asked.
const asked = { tasks: 0, task: 0, sample: 0 };

const answer = ({
  tasks = TASKS,
  task = ONE_TASK,
  sample = ONE_TASK_SAMPLE,
  evalTask = ONE_EVAL_TASK,
  evalSample = EVAL_SAMPLE_WITHOUT_DETAILS,
}: Answers = {}) => {
  server.use(
    http.get("*/api/status", () => HttpResponse.json(STATUS)),
    http.get("*/api/configuration", () => HttpResponse.json(CONFIGURATION)),
    http.get("*/api/tasks", () => {
      asked.tasks++;
      return tasks === "down" ? HttpResponse.error() : HttpResponse.json(tasks);
    }),
    http.get("*/api/task", () => {
      asked.task++;
      return HttpResponse.json(task);
    }),
    http.get("*/api/task/sample", () => {
      asked.sample++;
      return HttpResponse.json(sample);
    }),
    http.get("*/api/eval-task", () => HttpResponse.json(evalTask)),
    http.get("*/api/eval-task/sample", () => HttpResponse.json(evalSample))
  );
};

const renderAt = async (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />, { wrapper: withProviders(apiServer()) });
  await settle();
  return router;
};

const trail = () =>
  screen
    .getByRole("navigation", { name: "Where you are" })
    .textContent.split("›");
const grid = () => screen.getByRole("grid");
const headers = () =>
  within(grid())
    .getAllByRole("columnheader")
    .map((th) => th.textContent.trim());
const rows = () => within(grid()).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole("gridcell")
    .map((cell) => cell.textContent);
const section = (name: string) => within(screen.getByRole("region", { name }));
const samplesCard = () => screen.getByRole("region", { name: "Samples" });
const samples = () =>
  within(screen.getByRole("region", { name: "Samples" })).getAllByRole(
    "article"
  );
const sampleButtons = () =>
  within(screen.getByRole("region", { name: "Samples" })).getAllByRole(
    "button"
  );

const figures = () =>
  screen
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
const chip = () =>
  within(screen.getByRole("contentinfo")).getByRole("status", {
    name: "Server",
  });

// Text that would be a link, bold text and an image if anything read it as
// Markdown or HTML.
const HOSTILE =
  '**bold** [open](https://example.com) <img src="x" id="planted">';

/** The eval's first sample while it runs, so with its details. */
const RUNNING_SAMPLE: TaskSampleResponse = {
  ...EVAL_SAMPLE_WITHOUT_DETAILS,
  sample: {
    number: 1,
    sample_id: "monday",
    details: true,
    description: { text: "A full inbox", cut: false },
    input: { text: "Sort these.", cut: false },
    messages: null,
    messages_total: 0,
    messages_cut: false,
    metadata: null,
  },
};

beforeEach(() => {
  asked.tasks = asked.task = asked.sample = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
  vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
  stubLayout();
  // jsdom has no scrollTo, which the samples list calls as it mounts.
  Element.prototype.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the Tasks page", () => {
  it("has a tab of its own, between Calls and Configuration", async () => {
    answer();
    await renderAt("/tasks");

    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Overview",
      "Sessions",
      "Calls",
      "Tasks",
      "Configuration",
    ]);
    expect(
      nav.getByRole("link", { name: "Tasks" }).getAttribute("aria-current")
    ).toBe("page");
  });

  it("lists each task with where it was registered, and reads them again", async () => {
    answer();
    await renderAt("/tasks");

    expect(headers()).toEqual([
      "Task",
      "Source",
      "Description",
      "Samples",
      "Tools",
    ]);
    expect(rows().map(cells)).toEqual([
      ["swe_fix", "swe.yaml", "Fix the failing test.", "40", "1"],
      ["weather_report", "weather.yaml", "—none", "2", "0"],
      ["inbox_triage", "eval", "Sort the inbox.", "3", "—none"],
    ]);
    expect(screen.getByRole("contentinfo").textContent).toContain("3 tasks");

    // Tasks registered by evals come and go, so the list is read again.
    await advance(POLL_MS * 3);
    expect(asked.tasks).toBeGreaterThan(1);
  });

  it("says task name hidden for an eval's task the server left the name out of", async () => {
    const last = TASKS.tasks[2];
    if (last === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 0,
        tasks: [{ ...last, task: null, eval_id: null }],
      },
    });
    await renderAt("/tasks");

    expect(cells(rows()[0] ?? grid())[0]).toBe("task name hidden");
  });

  it("sorts a task without a name after the named ones, not as the words shown in its place", async () => {
    const [first, , last] = TASKS.tasks;
    if (first === undefined || last === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 1,
        tasks: [
          { ...last, task: null },
          { ...first, task: "zeta" },
        ],
      },
    });
    await renderAt("/tasks");

    fireEvent.click(within(grid()).getByText("Task"));
    await settle();

    expect(rows().map((row) => cells(row)[0])).toEqual([
      "zeta",
      "task name hidden",
    ]);
  });

  it("marks a description the server cut, and says where there are more tasks than listed", async () => {
    const first = TASKS.tasks[0];
    if (first === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 900,
        eval_total: 0,
        // The server lists the first 500 of a source's tasks.
        tasks: Array.from({ length: 500 }, (_, i) => ({
          ...first,
          number: i + 1,
          description: { text: "Fix the", cut: true },
        })),
      },
    });
    await renderAt("/tasks");

    expect(cells(rows()[0] ?? grid())[2]).toBe("Fix the…");
    expect(screen.getByRole("contentinfo").textContent).toContain(
      "First 500 of 900 tasks"
    );
  });

  it("says the server sent tasks it couldn't read, where it left rows out", async () => {
    const first = TASKS.tasks[0];
    if (first === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 2,
        eval_total: 0,
        tasks: [first, { ...first, number: "two" }],
      },
    });
    await renderAt("/tasks");

    const count = screen.getByText("1 of 2 tasks");
    expect(count.title).toBe(
      "The server sent 1 task that this page couldn't read."
    );
    expect(screen.queryByText(/^First/)).toBeNull();
  });

  it("doesn't say there are no tasks where it could read none of those sent", async () => {
    const first = TASKS.tasks[0];
    if (first === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 1,
        eval_total: 0,
        tasks: [{ ...first, number: "one" }],
      },
    });
    await renderAt("/tasks");

    expect(
      screen.getByText("The server sent 1 task that this page couldn't read.")
    ).toBeTruthy();
    expect(screen.queryByText(/^No tasks yet\./)).toBeNull();
  });

  it("says so where there are no tasks", async () => {
    answer({ tasks: { ...TASKS, total: 0, eval_total: 0, tasks: [] } });
    await renderAt("/tasks");

    expect(screen.getByText(/^No tasks yet\./)).toBeTruthy();
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("says the tasks could not be read, and asks again until they are", async () => {
    answer({ tasks: "down" });
    await renderAt("/tasks");
    expect(screen.getByText("Couldn't load the tasks.")).toBeTruthy();

    answer();
    await advance(POLL_MS);
    expect(rows()).toHaveLength(3);
  });

  it("opens a task's page from its row", async () => {
    answer();
    const router = await renderAt("/tasks");

    fireEvent.click(rows()[0] ?? grid());
    await settle();

    expect(router.state.location.pathname).toBe("/tasks/file/1");

    await router.navigate("/tasks");
    await settle();
    fireEvent.click(rows()[2] ?? grid());
    await settle();

    expect(router.state.location.pathname).toBe("/tasks/eval/1");
  });
});

describe("one task's page", () => {
  it("shows what the file says of the task, and lists its samples", async () => {
    answer();
    await renderAt("/tasks/file/1");

    expect(trail()).toEqual(["Sentinel", "Tasks", "swe_fix"]);
    // The task's own details and its samples are a card each.
    expect(screen.getByRole("region", { name: "Task details" })).toBeTruthy();
    expect(
      section("Samples").getByRole("heading", { level: 3 }).textContent
    ).toBe("Samples");
    expect(screen.getByText("/srv/sentinel/tasks/swe.yaml")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Copy the file's path" })
    ).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "swe_fix"
    );
    expect(
      section("Description").getByText(/Fix the failing test\./).textContent
    ).toBe("Fix the failing test.\nKeep the change small.");
    expect(section("Tools").getByRole("listitem").textContent).toBe(
      "bash (swe_tools/bash)"
    );
    const metadata = section("Metadata");
    expect(metadata.getByText("suite")).toBeTruthy();
    expect(metadata.getByText("nightly")).toBeTruthy();
    // A nested object is a group of its own, under its key.
    expect(metadata.getByText("limits")).toBeTruthy();
    expect(metadata.getByText("turns")).toBeTruthy();
    expect(metadata.getByText("12")).toBeTruthy();
    // Each sample is a row: its place and id, then the start of its
    // description and of its input, with the input alone where there is
    // no description.
    expect(samples().map((row) => row.textContent)).toEqual([
      "1django-101A date parsing bugMake test_dates pass.",
      "27system prompt\nFix the import.…",
    ]);
    expect(
      sampleButtons().map((button) => button.getAttribute("aria-expanded"))
    ).toEqual(["false", "false"]);
    expect(samplesCard().textContent).toContain("2 samples");
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("shows text as text, never as markup", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          description: {
            text: '<img src="x" id="planted"> <a href="//x">go</a>',
            cut: true,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    const description = section("Description");
    expect(description.getByText(/<img/).textContent).toBe(
      '<img src="x" id="planted"> <a href="//x">go</a>'
    );
    expect(document.getElementById("planted")).toBeNull();
    expect(description.queryByRole("link")).toBeNull();
    expect(
      description.getByText(
        "The server shortened this text. This is the first part."
      )
    ).toBeTruthy();
  });

  it("shows metadata as written: no markdown, link or image is made of it", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          metadata: {
            entries: [
              [
                "note",
                "**bold** [go](https://example.com) <img src=x id=planted>",
              ],
              [
                "picture",
                "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
              ],
              [
                "web_search",
                { query: "q", results: [{ url: "https://example.com/found" }] },
              ],
            ],
            total: 9,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    const region = screen.getByRole("region", { name: "Metadata" });
    expect(region.textContent).toContain(
      "**bold** [go](https://example.com) <img src=x id=planted>"
    );
    expect(region.textContent).toContain("https://example.com/found");
    expect(region.textContent).toContain("data:image/png;base64,iVBORw0KGgo");
    expect(region.querySelector("a, img, strong")).toBeNull();
    expect(document.getElementById("planted")).toBeNull();
    expect(
      within(region).getByText(
        "The server lists the first 3 of 9 metadata entries."
      )
    ).toBeTruthy();
  });

  it("says none for what the file gave nothing of", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          description: null,
          metadata: null,
          tools: [],
          tools_total: 0,
          samples: [],
          samples_total: 0,
        },
      },
    });
    await renderAt("/tasks/file/1");

    for (const name of ["Description", "Tools", "Metadata"]) {
      expect(section(name).getByText("none")).toBeTruthy();
    }
    expect(screen.getByText("This task has no samples.")).toBeTruthy();
  });

  it("says where the task has more samples and tools than are shown", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: { ...task, tools_total: 300, samples_total: 5000 },
      },
    });
    await renderAt("/tasks/file/1");

    expect(
      section("Tools").getByText("The server lists the first 1 of 300 tools.")
    ).toBeTruthy();
    expect(samplesCard().textContent).toContain("First 2 of 5,000 samples");
  });

  it.each([
    "/tasks/file/9",
    "/tasks/file/abc",
    "/tasks/file/0",
    "/tasks/other/1",
    "/tasks/eval/9",
  ])("says the task at %s is no longer available", async (path) => {
    answer({ task: NO_TASK, evalTask: NO_TASK });
    await renderAt(path);

    expect(
      screen.getByText(/^This task is no longer available\./)
    ).toBeTruthy();
    expect(trail()).toEqual(["Sentinel", "Tasks", "Task"]);
  });

  it("keeps metadata's plain values in the order the server gives them, number-like keys too", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          metadata: {
            entries: [
              ["zeta", "last letter"],
              ["10", "ten"],
              ["alpha", "first letter"],
            ],
            total: 3,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    expect(
      [
        ...screen
          .getByRole("region", { name: "Metadata" })
          .querySelectorAll("pre"),
      ].map((value) => value.textContent)
    ).toEqual(["last letter", "ten", "first letter"]);
  });

  it("puts metadata entries that hold more entries after the plain ones, each kind in the server's order", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          metadata: {
            entries: [
              ["10", { turns: 12 }],
              ["zeta", "y"],
              ["alpha", "x"],
            ],
            total: 3,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    const text = screen.getByRole("region", { name: "Metadata" }).textContent;
    const places = ["zeta", "alpha", "10", "turns"].map((key) =>
      text.indexOf(key)
    );
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("shows a task an eval registered, and which samples have details", async () => {
    answer();
    await renderAt("/tasks/eval/1");

    expect(trail()).toEqual(["Sentinel", "Tasks", "inbox_triage"]);
    expect(screen.getByText(/from eval/).textContent).toContain("eval_k3");
    expect(screen.getByText("Epochs")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Tools" })).toBeNull();
    // A sample that isn't running shows its id alone, and can't be opened.
    expect(samples().map((row) => row.textContent)).toEqual([
      "1mondayA full inbox",
      "2tuesday",
    ]);
    expect(sampleButtons()).toHaveLength(1);
    expect(
      screen.getByText("2 samples · details for 1").getAttribute("title")
    ).toBe(
      "The server has a sample's description, input and metadata while the eval runs the sample."
    );
  });

  it.each([
    ["has the Description column where a sample has one", ONE_TASK.task, true],
    [
      "leaves the Description column out where no sample has one",
      ONE_TASK.task && {
        ...ONE_TASK.task,
        samples: ONE_TASK.task.samples.map((sample) => ({
          ...sample,
          description: null,
        })),
      },
      false,
    ],
  ])("%s", async (_, task, described) => {
    answer({ task: { ...ONE_TASK, task } });
    await renderAt("/tasks/file/1");

    const headings = within(samplesCard()).getByText("Input").parentElement;
    expect(
      Array.from(headings?.children ?? []).map((cell) => cell.textContent)
    ).toEqual([
      "",
      "#",
      "Sample",
      ...(described ? ["Description"] : []),
      "Input",
    ]);
    // a row has a cell for each heading, and none left empty for Description
    expect(
      samples().map((row) => row.querySelector("button")?.childElementCount)
    ).toEqual(described ? [5, 5] : [4, 4]);
    expect(samples().map((row) => row.textContent)).toEqual(
      described
        ? [
            "1django-101A date parsing bugMake test_dates pass.",
            "27system prompt\nFix the import.…",
          ]
        : [
            "1django-101Make test_dates pass.",
            "27system prompt\nFix the import.…",
          ]
    );
  });

  it("opens a sample in place, and says which in the address", async () => {
    answer();
    const router = await renderAt("/tasks/file/1");
    expect(asked.sample).toBe(0);

    fireEvent.click(sampleButtons()[0] ?? document.body);
    await settle();

    expect(router.state.location.pathname).toBe("/tasks/file/1");
    expect(router.state.location.search).toBe("?sample=1");
    expect(sampleButtons()[0]?.getAttribute("aria-expanded")).toBe("true");
    const open = within(samples()[0] ?? document.body);
    expect(
      within(open.getByRole("region", { name: "Description" })).getByText(
        "A date parsing bug"
      )
    ).toBeTruthy();
    expect(
      within(open.getByRole("region", { name: "Input" })).getByText(
        "Make test_dates pass."
      )
    ).toBeTruthy();
    const metadata = within(open.getByRole("region", { name: "Metadata" }));
    expect(metadata.getByText("difficulty")).toBeTruthy();
    expect(metadata.getByText("hard")).toBeTruthy();
    expect(trail()).toEqual(["Sentinel", "Tasks", "swe_fix"]);

    fireEvent.click(sampleButtons()[0] ?? document.body);
    await settle();

    expect(router.state.location.search).toBe("");
    expect(sampleButtons()[0]?.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows Epochs for an eval's task, with a dash where the eval sent none", async () => {
    const task = ONE_EVAL_TASK.task;
    if (task === null) throw new Error("no task");
    answer({ evalTask: { ...ONE_EVAL_TASK, task: { ...task, epochs: null } } });
    await renderAt("/tasks/eval/1");

    expect(figures()).toEqual([
      ["Samples", "2"],
      ["Epochs", "—none"],
    ]);
  });

  it("doesn't show an answer for another sample under this sample's id", async () => {
    const sample = ONE_TASK_SAMPLE.sample;
    if (sample === null) throw new Error("no sample");
    answer({
      sample: {
        ...ONE_TASK_SAMPLE,
        sample: { ...sample, sample_id: "another" },
      },
    });
    await renderAt("/tasks/file/1?sample=1");

    const open = within(samples()[0] ?? document.body);
    expect(open.getByText("Couldn't load the sample.")).toBeTruthy();
    expect(open.queryByText("Loading…")).toBeNull();
    expect(open.queryByRole("region", { name: "Input" })).toBeNull();

    // The read is made again, and the sample is shown once the answer is its own.
    const before = asked.sample;
    answer();
    await advance(POLL_MS);
    expect(asked.sample).toBeGreaterThan(before);
    expect(
      within(samples()[0] ?? document.body).getByRole("region", {
        name: "Input",
      })
    ).toBeTruthy();
  });

  describe("with many samples", () => {
    const fileTask = ONE_TASK.task;
    const fileSample = ONE_TASK_SAMPLE.sample;
    if (fileTask === null || fileSample === null) throw new Error("no task");
    const MANY: TaskResponse = {
      ...ONE_TASK,
      task: {
        ...fileTask,
        samples: Array.from({ length: 1000 }, (_, index) => ({
          number: index + 1,
          sample_id: `sample-${index + 1}`,
          description: null,
          input: { text: `Input ${index + 1}`, cut: false },
          details: true,
        })),
        samples_total: 1000,
      },
    };

    // The element the list scrolls, known once the list has scrolled it.
    const scrolled: Element[] = [];

    // Answers for the sample the request names, and keeps where the list
    // was last scrolled to.
    const many = () => {
      const tops: number[] = [];
      answer({ task: MANY });
      server.use(
        http.get("*/api/task/sample", ({ request }) => {
          const number = Number(
            new URL(request.url).searchParams.get("number")
          );
          return HttpResponse.json<TaskSampleResponse>({
            ...ONE_TASK_SAMPLE,
            sample: {
              ...fileSample,
              number,
              sample_id: `sample-${number}`,
            },
          });
        })
      );
      // jsdom lays nothing out and scrolls nothing: the list is as long as
      // its rows need, and is wherever it was last scrolled to.
      Element.prototype.scrollTo = function (to?: ScrollToOptions | number) {
        if (typeof to !== "object") return;
        tops.push(to.top ?? 0);
        scrolled.push(this);
        fireEvent.scroll(this);
      };
      vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(
        () => tops.at(-1) ?? 0
      );
      vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(
        1_000_000
      );
      return tops;
    };

    const scrollTo = async (top: number) => {
      act(() => {
        scrolled.at(-1)?.scrollTo({ top });
      });
      await advance(100);
    };
    const listed = () =>
      samples().map((sample) => within(sample).getByRole("button").textContent);

    const last = (tops: number[]) => tops.at(-1);

    it("scrolls to the sample the address names, and to the next one it changes to", async () => {
      const tops = many();
      const router = await renderAt("/tasks/file/1?sample=900");
      await advance(100);
      const asked = samples().find((sample) =>
        within(sample).queryByText("sample-900")
      );
      if (asked === undefined) throw new Error("sample 900 isn't drawn");
      expect(
        within(asked).getByRole("button").getAttribute("aria-expanded")
      ).toBe("true");
      expect(
        within(asked).getByRole("region", { name: "Input" }).textContent
      ).toContain("Make test_dates pass.");

      const before = tops.length;
      await router.navigate("/tasks/file/1?sample=1");
      await advance(100);

      expect(tops.length).toBeGreaterThan(before);
      expect(last(tops)).toBe(0);
      expect(sampleButtons()[0]?.getAttribute("aria-expanded")).toBe("true");
      expect(
        within(samples()[0] ?? document.body).getByRole("region", {
          name: "Input",
        })
      ).toBeTruthy();
    });

    it("keeps what it read of the open sample while its row is long scrolled out of the list, and back", async () => {
      many();
      await renderAt("/tasks/file/1?sample=1");
      await advance(100);
      const input = () =>
        within(samples()[0] ?? document.body).getByRole("region", {
          name: "Input",
        }).textContent;
      expect(input()).toContain("Make test_dates pass.");

      server.use(http.get("*/api/task/sample", () => HttpResponse.error()));
      await scrollTo(500 * 72);
      expect(listed().some((row) => /sample-1(?!\d)/.test(row))).toBe(false);
      // longer than anything read is kept once nothing on the page reads it
      await advance(10 * 60_000);
      await scrollTo(0);

      expect(listed()[0]).toContain("sample-1");
      expect(input()).toContain("Make test_dates pass.");
      expect(
        within(samplesCard()).queryByText("Couldn't load the sample.")
      ).toBeNull();
      // ten minutes of polling is slow on a busy runner
    }, 30_000);

    it("doesn't scroll for a click, and scrolls again to a sample once clicked where the address comes back to it", async () => {
      const tops = many();
      const router = await renderAt("/tasks/file/1");
      await advance(100);
      const mounted = tops.length;

      fireEvent.click(sampleButtons()[0] ?? document.body);
      await advance(100);
      fireEvent.click(sampleButtons()[0] ?? document.body);
      await advance(100);
      expect(tops).toHaveLength(mounted);

      await router.navigate("/tasks/file/1?sample=900");
      await advance(100);
      const away = tops.length;
      expect(away).toBeGreaterThan(mounted);

      await router.navigate("/tasks/file/1?sample=1");
      await advance(100);
      expect(tops.length).toBeGreaterThan(away);
      expect(last(tops)).toBe(0);
    });

    const buttonOf = (id: string) => {
      const row = samples().find((sample) => within(sample).queryByText(id));
      if (row === undefined) throw new Error(`${id} isn't drawn`);
      return within(row).getByRole("button");
    };

    it("scrolls to a sample clicked below the open one, which closes above it, and not to one clicked above", async () => {
      const tops = many();
      const router = await renderAt("/tasks/file/1?sample=3");
      await advance(100);
      // Where a link to sample 3 puts it.
      const linked = last(tops);
      await router.navigate("/tasks/file/1");
      await scrollTo(0);

      fireEvent.click(buttonOf("sample-1"));
      await advance(100);
      const opened = tops.length;
      fireEvent.click(buttonOf("sample-3"));
      await advance(100);
      expect(tops.length).toBeGreaterThan(opened);
      expect(linked).toBeGreaterThan(0);
      expect(last(tops)).toBe(linked);
      expect(buttonOf("sample-3").getAttribute("aria-expanded")).toBe("true");

      const below = tops.length;
      fireEvent.click(buttonOf("sample-2"));
      await advance(100);
      expect(buttonOf("sample-2").getAttribute("aria-expanded")).toBe("true");
      expect(tops).toHaveLength(below);
    });
  });

  it("keeps an eval's sample open once the eval has finished it, and says why its details are gone", async () => {
    const task = ONE_EVAL_TASK.task;
    if (task === null) throw new Error("no task");
    answer({ evalSample: RUNNING_SAMPLE });
    await renderAt("/tasks/eval/1?sample=1");
    expect(
      within(samples()[0] ?? document.body).getByText("Sort these.")
    ).toBeTruthy();

    answer({
      evalTask: {
        ...ONE_EVAL_TASK,
        task: {
          ...task,
          samples: task.samples.map((sample) => ({
            ...sample,
            details: false,
            description: null,
            input: null,
          })),
        },
      },
      evalSample: {
        ...RUNNING_SAMPLE,
        sample:
          RUNNING_SAMPLE.sample === null
            ? null
            : {
                ...RUNNING_SAMPLE.sample,
                details: false,
                description: null,
                input: null,
              },
      },
    });
    await advance(POLL_MS);

    expect(
      screen.queryByText(
        "Couldn't update the task. These samples may be out of date."
      )
    ).toBeNull();
    const row = samples()[0] ?? document.body;
    expect(within(row).getByRole("button").getAttribute("aria-expanded")).toBe(
      "true"
    );
    expect(within(row).queryByText("Sort these.")).toBeNull();
    expect(
      within(row).getByText(
        "The server has this sample's description, input and metadata only while the eval runs the sample."
      )
    ).toBeTruthy();
  });

  it("keeps the open sample listed under a search that matched what the eval has since taken away", async () => {
    const task = ONE_EVAL_TASK.task;
    if (task === null) throw new Error("no task");
    answer({ evalSample: RUNNING_SAMPLE });
    await renderAt("/tasks/eval/1?sample=1");
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search samples" }),
      { target: { value: "full inbox" } }
    );
    expect(samples()).toHaveLength(1);

    answer({
      evalTask: {
        ...ONE_EVAL_TASK,
        task: {
          ...task,
          samples: task.samples.map((sample) => ({
            ...sample,
            description: null,
            input: null,
            details: false,
          })),
        },
      },
      evalSample: {
        ...RUNNING_SAMPLE,
        sample:
          RUNNING_SAMPLE.sample === null
            ? null
            : {
                ...RUNNING_SAMPLE.sample,
                details: false,
                description: null,
                input: null,
              },
      },
    });
    await advance(POLL_MS);

    expect(samples()).toHaveLength(1);
    const row = within(samples()[0] ?? document.body);
    expect(row.getByRole("button").getAttribute("aria-expanded")).toBe("true");
    expect(
      row.getByText(
        "The server has this sample's description, input and metadata only while the eval runs the sample."
      )
    ).toBeTruthy();
  });

  it("says an open sample may be out of date where the server stops answering for it", async () => {
    answer({ evalSample: RUNNING_SAMPLE });
    await renderAt("/tasks/eval/1?sample=1");
    const row = () => within(samples()[0] ?? document.body);
    expect(row().queryByText(/may be out of date/)).toBeNull();

    server.use(http.get("*/api/eval-task/sample", () => HttpResponse.error()));
    await advance(POLL_MS);

    expect(row().getByText("Sort these.")).toBeTruthy();
    expect(
      row().getByText("Couldn't update the sample. It may be out of date.")
    ).toBeTruthy();
  });

  it("shows a metadata string as written, where it reads as JSON or a number or has spaces around it", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    const written = ['{"a": 1,  "b": [2]}', "  padded  ", "42", "true", "null"];
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          metadata: {
            entries: written.map((value, index) => [`key${index}`, value]),
            total: written.length,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    const region = screen.getByRole("region", { name: "Metadata" });
    expect(
      [...region.querySelectorAll("pre")].map((pre) => pre.textContent)
    ).toEqual(written);
  });

  it("shows a metadata number as written, however small or long", async () => {
    const task = ONE_TASK.task;
    if (task === null) throw new Error("no task");
    answer({
      task: {
        ...ONE_TASK,
        task: {
          ...task,
          metadata: {
            entries: [
              ["epsilon", 0.000001],
              ["ratio", 0.123456789],
              ["seed", 1234567],
              ["tags", []],
              ["limits", {}],
            ],
            total: 5,
          },
        },
      },
    });
    await renderAt("/tasks/file/1");

    const metadata = within(screen.getByRole("region", { name: "Metadata" }));
    expect(metadata.getByText("0.000001")).toBeTruthy();
    expect(metadata.getByText("0.123456789")).toBeTruthy();
    expect(metadata.getByText("1234567")).toBeTruthy();
    expect(metadata.getByText("[]")).toBeTruthy();
    expect(metadata.getByText("{}")).toBeTruthy();
  });

  it("opens the sample a link names", async () => {
    answer();
    await renderAt("/tasks/file/1?sample=1");

    expect(
      sampleButtons().map((button) => button.getAttribute("aria-expanded"))
    ).toEqual(["true", "false"]);
    expect(
      within(samples()[0] ?? document.body).getByRole("region", {
        name: "Input",
      })
    ).toBeTruthy();
  });

  it.each([
    ["/tasks/file/1/samples/2", "/tasks/file/1", "?sample=2"],
    ["/tasks/file/1/samples/x", "/tasks/file/1", ""],
  ])(
    "leads from a sample's old address %s to its task",
    async (path, to, search) => {
      answer();
      const router = await renderAt(path);

      expect(router.state.location.pathname).toBe(to);
      expect(router.state.location.search).toBe(search);
    }
  );

  it.each<[string, Partial<NonNullable<TaskSampleResponse["sample"]>>]>([
    ["input", { input: { text: HOSTILE, cut: false } }],
    [
      "chat messages",
      {
        input: null,
        messages: [{ role: "user", text: HOSTILE }],
        messages_total: 1,
      },
    ],
  ])(
    "shows a sample's %s as written: no markdown, link or image is made of it",
    async (_what, fields) => {
      const sample = ONE_TASK_SAMPLE.sample;
      if (sample === null) throw new Error("no sample");
      answer({
        sample: { ...ONE_TASK_SAMPLE, sample: { ...sample, ...fields } },
      });
      await renderAt("/tasks/file/1?sample=1");

      const input = within(samples()[0] ?? document.body).getByRole("region", {
        name: "Input",
      });
      expect(input.textContent).toContain(HOSTILE);
      expect(input.querySelector("a, img, strong")).toBeNull();
      expect(document.getElementById("planted")).toBeNull();
    }
  );

  it("shows chat messages each with who it is from, and says what was left out", async () => {
    const sample = ONE_TASK_SAMPLE.sample;
    if (sample === null) throw new Error("no sample");
    answer({
      sample: {
        ...ONE_TASK_SAMPLE,
        sample: {
          ...sample,
          input: null,
          messages: [
            { role: "system", text: "Be careful." },
            { role: "user", text: "What is in this picture?\n[image]" },
          ],
          messages_total: 5,
          messages_cut: true,
        },
      },
    });
    await renderAt("/tasks/file/1?sample=1");

    const input = within(
      within(samples()[0] ?? document.body).getByRole("region", {
        name: "Input",
      })
    );
    expect(
      [
        ...(input
          .getByText("system")
          .parentElement?.parentElement?.querySelectorAll("pre") ?? []),
      ].map((text) => [
        text.previousElementSibling?.textContent,
        text.textContent,
      ])
    ).toEqual([
      ["system", "Be careful."],
      ["user", "What is in this picture?\n[image]"],
    ]);
    expect(
      input.getByText("The server lists the first 2 of 5 messages.")
    ).toBeTruthy();
    expect(
      input.getByText("The server shortened this text. This is the first part.")
    ).toBeTruthy();
  });

  it("says none for an input of no messages", async () => {
    const sample = ONE_TASK_SAMPLE.sample;
    if (sample === null) throw new Error("no sample");
    answer({
      sample: {
        ...ONE_TASK_SAMPLE,
        sample: { ...sample, input: null, messages: [] },
      },
    });
    await renderAt("/tasks/file/1?sample=1");

    expect(
      within(
        within(samples()[0] ?? document.body).getByRole("region", {
          name: "Input",
        })
      ).getByText("none")
    ).toBeTruthy();
  });

  it("says an open sample's details are gone where the server has none now", async () => {
    answer({ sample: NO_TASK_SAMPLE });
    await renderAt("/tasks/file/1?sample=1");

    expect(
      screen.getByText(
        "The server doesn't have this sample's description, input and metadata."
      )
    ).toBeTruthy();
  });

  it("opens no sample for a number in the address that names none", async () => {
    answer();
    await renderAt("/tasks/file/1?sample=9");

    expect(
      sampleButtons().map((button) => button.getAttribute("aria-expanded"))
    ).toEqual(["false", "false"]);
    expect(asked.sample).toBe(0);
  });

  it("searches the samples by id, description and input", async () => {
    answer();
    await renderAt("/tasks/file/1");
    const box = screen.getByRole("searchbox", { name: "Search samples" });

    fireEvent.change(box, { target: { value: "IMPORT" } });
    expect(samples().map((row) => row.textContent)).toEqual([
      "27system prompt\nFix the import.…",
    ]);
    expect(samplesCard().textContent).toContain("Showing 1 of 2 samples");

    fireEvent.change(box, { target: { value: "django" } });
    expect(samples()).toHaveLength(1);

    fireEvent.change(box, { target: { value: "parsing" } });
    expect(samples()).toHaveLength(1);

    fireEvent.change(box, { target: { value: "nothing like this" } });
    expect(screen.getByText("No samples match the search.")).toBeTruthy();
  });

  it("has the samples search as it was left on coming back to the task", async () => {
    answer();
    const router = await renderAt("/tasks/file/1");
    const box = () =>
      screen.getByRole<HTMLInputElement>("searchbox", {
        name: "Search samples",
      });

    fireEvent.change(box(), { target: { value: "IMPORT" } });
    expect(samples()).toHaveLength(1);

    await router.navigate("/tasks");
    await settle();
    await router.navigate("/tasks/file/1");
    await settle();

    expect(box().value).toBe("IMPORT");
    expect(samples()).toHaveLength(1);
  });

  it("asks for a task again until it is read", async () => {
    server.use(
      http.get("*/api/status", () => HttpResponse.json(STATUS)),
      http.get("*/api/task", () => HttpResponse.error())
    );
    await renderAt("/tasks/file/1");
    expect(screen.getByText("Couldn't load the task.")).toBeTruthy();

    answer();
    await advance(POLL_MS);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "swe_fix"
    );
  });

  it("keeps the footer's chip as it is after one failed read of a task, as after one failed poll", async () => {
    server.use(
      http.get("*/api/status", () => HttpResponse.json(STATUS)),
      http.get("*/api/task", () => HttpResponse.error())
    );
    await renderAt("/tasks/file/1");

    expect(screen.getByText("Couldn't load the task.")).toBeTruthy();
    expect(chip().textContent).toBe("Serving");
  });

  it("no longer shows a task once the server has started again", async () => {
    answer();
    await renderAt("/tasks");
    answer({ task: { ...ONE_TASK, since: "2026-06-02T00:00:00Z" } });
    fireEvent.click(rows()[0] ?? grid());
    await settle();

    expect(
      screen.getByText(/^This task is no longer available\./)
    ).toBeTruthy();
  });
});
