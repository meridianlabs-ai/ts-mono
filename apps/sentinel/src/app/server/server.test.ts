import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { STATUS } from "../../test/fixtures";
import { fakeApi } from "../../test/providers";

import { AnotherServerError, createServer } from "./server";

const serverOf = (started: () => string) =>
  createServer(
    fakeApi({
      getStatus: () => Promise.resolve({ ...STATUS, started: started() }),
    }),
    () => new QueryClient()
  );

describe("which server the page reads", () => {
  it("is another once an answer gives another start", async () => {
    let started = "2026-06-01T08:00:00Z";
    const server = serverOf(() => started);
    await server.api.getStatus();
    started = "2026-06-01T09:00:00Z";

    await expect(server.api.getStatus()).rejects.toBeInstanceOf(
      AnotherServerError
    );
    expect(server.serving().visit).toBe(2);
  });

  it.each([
    ["the same instant written another way", "2026-06-01T08:00:00.000+00:00"],
    ["a start that doesn't read as a time", "not a time"],
  ])("is the same one after %s", async (_, second) => {
    let started = "2026-06-01T08:00:00Z";
    const server = serverOf(() => started);
    await server.api.getStatus();
    started = second;

    await server.api.getStatus();
    await server.api.getStatus();

    expect(server.serving().visit).toBe(1);
  });

  it("is the same one while every answer's start doesn't read as a time", async () => {
    const server = serverOf(() => "not a time");

    await server.api.getStatus();
    await server.api.getStatus();

    expect(server.serving().visit).toBe(1);
  });
});

describe("the server a place in the history was opened on", () => {
  it("is unknown for a place that carries nothing, and the one serving once marked", () => {
    const server = serverOf(() => STATUS.started);

    expect(server.openedOn(null)).toBeNull();
    expect(server.openedOn(server.marked(null))).toBe(1);
  });

  it("keeps what the place carried, and is not marked twice", () => {
    const server = serverOf(() => STATUS.started);

    const marked = server.marked({ from: "calls" });

    expect(marked).toMatchObject({ from: "calls" });
    expect(server.marked(marked)).toBeNull();
  });

  it("is unknown for a mark made before the page was loaded again", () => {
    const marked = serverOf(() => STATUS.started).marked(null);

    expect(serverOf(() => STATUS.started).openedOn(marked)).toBeNull();
  });
});
