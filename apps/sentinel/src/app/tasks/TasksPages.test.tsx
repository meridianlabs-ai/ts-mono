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
import type {
  TaskResponse,
  TaskSampleResponse,
  TasksResponse,
} from "../../types/api-types";
import { routes } from "../routes";
import { POLL_MS } from "../server/queries";

interface Answers {
  tasks?: TasksResponse | "down";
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

  it("says task not shown for an eval's task the server left the name out of", async () => {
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

    expect(cells(rows()[0] ?? grid())[0]).toBe("task not shown");
  });

  it("marks a description the server cut, and says where there are more tasks than listed", async () => {
    const first = TASKS.tasks[0];
    if (first === undefined) throw new Error("no task");
    answer({
      tasks: {
        ...TASKS,
        total: 900,
        eval_total: 0,
        tasks: [{ ...first, description: { text: "Fix the", cut: true } }],
      },
    });
    await renderAt("/tasks");

    expect(cells(rows()[0] ?? grid())[2]).toBe("Fix the…");
    expect(screen.getByRole("contentinfo").textContent).toContain(
      "First 1 of 900 tasks"
    );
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
    expect(screen.getByText("The tasks could not be read.")).toBeTruthy();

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
      description.getByText("This is long, so only the first part is shown.")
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
    expect(region.querySelector("a, img, strong")).toBeNull();
    expect(document.getElementById("planted")).toBeNull();
    expect(
      within(region).getByText(
        "The metadata is large, so only the first 3 of 9 entries are shown."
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
      section("Tools").getByText("The first 1 of 300 tools are shown.")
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

  it("keeps metadata in the order the server gives it, number-like keys too", async () => {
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

    const text = screen.getByRole("region", { name: "Metadata" }).textContent;
    expect(text.indexOf("zeta")).toBeLessThan(text.indexOf("ten"));
    expect(text.indexOf("ten")).toBeLessThan(text.indexOf("alpha"));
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
      screen.getByText(/are available while\s+it is running\./)
    ).toBeTruthy();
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
    expect(input.getByText("system")).toBeTruthy();
    expect(input.getByText("Be careful.")).toBeTruthy();
    expect(input.getByText("user")).toBeTruthy();
    expect(input.getByText(/\[image\]/)).toBeTruthy();
    expect(
      input.getByText("The first 2 of 5 messages are shown.")
    ).toBeTruthy();
    expect(
      input.getByText("This is long, so only the first part is shown.")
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
      screen.getByText(/^This sample's details are not available right now\./)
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
    expect(screen.getByText("The task could not be read.")).toBeTruthy();

    answer();
    await advance(POLL_MS);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      "swe_fix"
    );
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
