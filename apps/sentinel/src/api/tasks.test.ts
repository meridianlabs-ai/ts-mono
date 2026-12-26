// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import {
  EVAL_SAMPLE_WITHOUT_DETAILS,
  NO_TASK,
  NO_TASK_SAMPLE,
  ONE_EVAL_TASK,
  ONE_TASK,
  ONE_TASK_SAMPLE,
  TASKS,
} from "../test/fixtures";
import { server } from "../test/setup-msw";

import { apiServer } from "./api-server";

const task = ONE_TASK.task;
const sample = ONE_TASK_SAMPLE.sample;
const messages = {
  ...ONE_TASK_SAMPLE,
  sample: {
    ...sample,
    input: null,
    messages: [{ role: "user", text: "hello" }],
    messages_total: 3,
    messages_cut: true,
  },
};

const NO_SUCH_TASK = {
  ...NO_TASK_SAMPLE,
  task_found: false,
  task: null,
};

describe("the tasks", () => {
  it("reads the list, one task and one sample, asking by number", async () => {
    const asked: string[] = [];
    const seen = (request: Request) => {
      const url = new URL(request.url);
      asked.push(url.pathname + url.search);
    };
    server.use(
      http.get("*/api/tasks", ({ request }) => {
        seen(request);
        return HttpResponse.json(TASKS);
      }),
      http.get("*/api/task", ({ request }) => {
        seen(request);
        return HttpResponse.json(ONE_TASK);
      }),
      http.get("*/api/task/sample", ({ request }) => {
        seen(request);
        return HttpResponse.json(ONE_TASK_SAMPLE);
      })
    );
    await expect(apiServer().getTasks()).resolves.toEqual(TASKS);
    await expect(apiServer().getTask("file", 1)).resolves.toEqual(ONE_TASK);
    await expect(apiServer().getTaskSample("file", 1, 1)).resolves.toEqual(
      ONE_TASK_SAMPLE
    );
    expect(asked).toEqual([
      "/api/tasks",
      "/api/task?number=1",
      "/api/task/sample?task=1&number=1",
    ]);
  });

  it.each([
    [
      "samples too large for a browser to read",
      // JSON has no Infinity: this is what a browser makes of 1e999.
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], samples: "huge" }] },
    ],
    [
      "a task numbered 0",
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], number: 0 }] },
    ],
    [
      "a description that is plain text",
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], description: "x" }] },
    ],
    [
      "samples that are no count",
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], samples: -1 }] },
    ],
    [
      "a task registered some other way",
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], registered: "other" }] },
    ],
    [
      "a folder task with no name",
      { ...TASKS, tasks: [{ ...TASKS.tasks[0], task: null }] },
    ],
    [
      "an eval's task with tools",
      { ...TASKS, tasks: [{ ...TASKS.tasks[2], tools: 1 }] },
    ],
  ])("leaves out a row with %s and keeps the rest", async (_, body) => {
    const others = TASKS.tasks.filter(
      (each) =>
        !body.tasks.some(
          (bad) =>
            bad.number === each.number && bad.registered === each.registered
        )
    );
    server.use(
      http.get("*/api/tasks", () =>
        HttpResponse.text(
          JSON.stringify({
            ...body,
            tasks: [...body.tasks, ...others],
          }).replace('"samples":"huge"', '"samples":1e999')
        )
      )
    );
    await expect(apiServer().getTasks()).resolves.toEqual({
      ...TASKS,
      tasks: others,
    });
  });

  it("reads an eval's task that says no epochs", async () => {
    const eval_ = TASKS.tasks.find((each) => each.registered === "eval");
    const tasks = { ...TASKS, tasks: [{ ...eval_, epochs: null }] };
    server.use(http.get("*/api/tasks", () => HttpResponse.json(tasks)));
    await expect(apiServer().getTasks()).resolves.toEqual(tasks);
  });

  it("asks a route of its own for a task an eval registered", async () => {
    const asked: string[] = [];
    const seen = (request: Request) => {
      const url = new URL(request.url);
      asked.push(url.pathname + url.search);
    };
    server.use(
      http.get("*/api/eval-task", ({ request }) => {
        seen(request);
        return HttpResponse.json(ONE_EVAL_TASK);
      }),
      http.get("*/api/eval-task/sample", ({ request }) => {
        seen(request);
        return HttpResponse.json(EVAL_SAMPLE_WITHOUT_DETAILS);
      })
    );
    await expect(apiServer().getTask("eval", 1)).resolves.toEqual(
      ONE_EVAL_TASK
    );
    await expect(apiServer().getTaskSample("eval", 1, 2)).resolves.toEqual(
      EVAL_SAMPLE_WITHOUT_DETAILS
    );
    expect(asked).toEqual([
      "/api/eval-task?number=1",
      "/api/eval-task/sample?task=1&number=2",
    ]);
  });

  it("reads an eval's task the server left the name out of", async () => {
    const body = {
      ...ONE_EVAL_TASK,
      task: { ...ONE_EVAL_TASK.task, task: null, eval_id: null },
    };
    server.use(http.get("*/api/eval-task", () => HttpResponse.json(body)));
    await expect(apiServer().getTask("eval", 1)).resolves.toEqual(body);
  });

  it.each([
    ["a task from the tasks folder", ONE_TASK],
    [
      "a task with tools",
      {
        ...ONE_EVAL_TASK,
        task: {
          ...ONE_EVAL_TASK.task,
          tools: [{ name: "bash", registry_name: "tools/bash" }],
          tools_total: 1,
        },
      },
    ],
    [
      "a task with a file",
      { ...ONE_EVAL_TASK, task: { ...ONE_EVAL_TASK.task, file: "swe.yaml" } },
    ],
    [
      "a task with a path",
      {
        ...ONE_EVAL_TASK,
        task: { ...ONE_EVAL_TASK.task, path: "/t/swe.yaml" },
      },
    ],
  ])("rejects, for an eval's task, %s", async (_, body) => {
    server.use(http.get("*/api/eval-task", () => HttpResponse.json(body)));
    await expect(apiServer().getTask("eval", 1)).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it("rejects a sample without details that still has an input", async () => {
    const body = {
      ...EVAL_SAMPLE_WITHOUT_DETAILS,
      sample: {
        ...EVAL_SAMPLE_WITHOUT_DETAILS.sample,
        input: { text: "x", cut: false },
      },
    };
    server.use(
      http.get("*/api/eval-task/sample", () => HttpResponse.json(body))
    );
    await expect(apiServer().getTaskSample("eval", 1, 2)).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["no task", NO_TASK],
    [
      "a task with nothing given of it",
      {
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
    ],
  ])("reads %s", async (_, body) => {
    server.use(http.get("*/api/task", () => HttpResponse.json(body)));
    await expect(apiServer().getTask("file", 1)).resolves.toEqual(body);
  });

  it.each([
    ["no sample", NO_TASK_SAMPLE],
    ["no task", NO_SUCH_TASK],
    ["chat messages", messages],
  ])("reads a sample's answer with %s", async (_, body) => {
    server.use(http.get("*/api/task/sample", () => HttpResponse.json(body)));
    await expect(apiServer().getTaskSample("file", 1, 1)).resolves.toEqual(
      body
    );
  });

  it.each([
    ["no total", { ...TASKS, total: undefined }],
    ["no since", { ...TASKS, since: undefined }],
    ["more listed than there are", { ...TASKS, total: 1 }],
    ["more of evals listed than there are", { ...TASKS, eval_total: 0 }],
    [
      "a number given twice",
      { ...TASKS, tasks: [TASKS.tasks[0], TASKS.tasks[0]] },
    ],
  ])("rejects tasks with %s", async (_, body) => {
    server.use(http.get("*/api/tasks", () => HttpResponse.json(body)));
    await expect(apiServer().getTasks()).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["another task's number", { task: { ...task, number: 2 } }],
    ["an eval's task", ONE_EVAL_TASK],
    ["no name", { task: { ...task, task: null } }],
    ["more tools than it says", { task: { ...task, tools_total: 0 } }],
    ["more samples than it says", { task: { ...task, samples_total: 1 } }],
    [
      "a tool with no registry name",
      { task: { ...task, tools: [{ name: "bash" }] } },
    ],
    [
      "a sample with no id",
      {
        task: {
          ...task,
          samples: [
            { number: 1, description: null, input: null, details: true },
          ],
        },
      },
    ],
    [
      "a sample that doesn't say whether it has details",
      {
        task: {
          ...task,
          samples: [
            { number: 1, sample_id: "a", description: null, input: null },
          ],
        },
      },
    ],
    [
      "a sample with no input preview",
      {
        task: {
          ...task,
          samples: [
            { number: 1, sample_id: "a", description: null, details: true },
          ],
        },
      },
    ],
    [
      "a sample without details that still has an input preview",
      {
        task: {
          ...task,
          samples: [
            {
              number: 1,
              sample_id: "a",
              description: null,
              input: { text: "x", cut: false },
              details: false,
            },
          ],
        },
      },
    ],
    [
      "metadata that is an object",
      { task: { ...task, metadata: { suite: "nightly" } } },
    ],
    [
      "metadata whose entries are an object",
      { task: { ...task, metadata: { entries: { suite: "x" }, total: 1 } } },
    ],
    [
      "a metadata entry with no key",
      { task: { ...task, metadata: { entries: [["only"]], total: 1 } } },
    ],
  ])("rejects a task with %s", async (_, given) => {
    const body = { since: ONE_TASK.since, ...given };
    server.use(http.get("*/api/task", () => HttpResponse.json(body)));
    await expect(apiServer().getTask("file", 1)).rejects.toThrow(
      /Unexpected response shape/
    );
  });

  it.each([
    ["another task's number", { ...ONE_TASK_SAMPLE, task_number: 2 }],
    [
      "another sample's number",
      { ...ONE_TASK_SAMPLE, sample: { ...sample, number: 2 } },
    ],
    ["a sample of no task", { ...ONE_TASK_SAMPLE, task_found: false }],
    ["a folder task with no name", { ...ONE_TASK_SAMPLE, task: null }],
    ["a sample of an eval's task", { ...ONE_TASK_SAMPLE, registered: "eval" }],
    [
      "both a text and messages",
      {
        ...messages,
        sample: { ...messages.sample, input: { text: "x", cut: false } },
      },
    ],
    [
      "neither a text nor messages",
      { ...ONE_TASK_SAMPLE, sample: { ...sample, input: null } },
    ],
    [
      "a message with no role",
      {
        ...messages,
        sample: { ...messages.sample, messages: [{ text: "hello" }] },
      },
    ],
    [
      "more messages than it says",
      { ...messages, sample: { ...messages.sample, messages_total: 0 } },
    ],
  ])("rejects a sample with %s", async (_, body) => {
    server.use(http.get("*/api/task/sample", () => HttpResponse.json(body)));
    await expect(apiServer().getTaskSample("file", 1, 1)).rejects.toThrow(
      /Unexpected response shape/
    );
  });
});
