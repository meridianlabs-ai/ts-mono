import { describe, expect, it, vi } from "vitest";

import { LogFilesResponse, LogHandle } from "@tsmono/inspect-common";

import { ClientAPI } from "../client/api/types";

import { ListingUpdate } from "./fetchEngine";
import { ListingTarget, syncListing } from "./listingSync";
import { testClientAPI } from "./testFixtures";

const handle = (name: string, mtime?: number): LogHandle => ({ name, mtime });

const apiWith = (response: LogFilesResponse): ClientAPI =>
  testClientAPI({
    get_logs: vi.fn().mockResolvedValue(response),
  });

const targetWith = (local: LogHandle[], synced = true) => {
  const applied: ListingUpdate[] = [];
  const target: ListingTarget = {
    listing: () => Promise.resolve(local),
    synced: () => synced,
    applyListing: (update) => {
      applied.push(update);
      return Promise.resolve(update.listing);
    },
  };
  return { target, applied };
};

describe("syncListing", () => {
  it("first sync (empty local): full incremental fetch, everything invalidated", async () => {
    const server = [handle("a.eval", 10), handle("b.eval", 20)];
    const { target, applied } = targetWith([]);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied).toEqual([
      {
        listing: server,
        invalidated: ["a.eval", "b.eval"],
        deleted: [],
        complete: true,
        persistListing: true,
      },
    ]);
  });

  it("incremental response: newer/new/missing-mtime files invalidated, no deletes", async () => {
    const local = [
      handle("stale.eval", 10),
      handle("fresh.eval", 30),
      handle("nomtime.eval", 5),
    ];
    const server = [
      handle("stale.eval", 20),
      handle("fresh.eval", 30),
      handle("nomtime.eval"),
      handle("new.eval", 40),
    ];
    const { target, applied } = targetWith(local);

    await syncListing(
      apiWith({ files: server, response_type: "incremental" }),
      target
    );

    expect(applied[0]?.invalidated).toEqual([
      "stale.eval",
      "nomtime.eval",
      "new.eval",
    ]);
    expect(applied[0]?.deleted).toEqual([]);
    expect(applied[0]?.complete).toBe(false);
    expect(applied[0]?.persistListing).toBe(true);
  });

  it("full response: local files absent from the server are deleted", async () => {
    const local = [handle("keep.eval", 10), handle("gone.eval", 10)];
    const server = [handle("keep.eval", 10)];
    const { target, applied } = targetWith(local);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied[0]?.deleted).toEqual(["gone.eval"]);
    expect(applied[0]?.invalidated).toEqual([]);
  });

  it("static local list (no mtimes): a changed server list deletes ghosts and persists", async () => {
    const local = [handle("a.eval"), handle("b.eval")];
    const server = [handle("a.eval"), handle("c.eval")];
    const { target, applied } = targetWith(local);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied).toEqual([
      {
        listing: server,
        invalidated: ["a.eval", "c.eval"],
        deleted: ["b.eval"],
        complete: true,
        persistListing: true,
      },
    ]);
  });

  it("a row with no mtime beside a server that has them is no static list: the listing is persisted", async () => {
    const server = [handle("opened.eval", 10)];
    const { target, applied } = targetWith([handle("opened.eval")], false);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied).toEqual([
      {
        listing: server,
        invalidated: ["opened.eval"],
        deleted: [],
        complete: true,
        persistListing: true,
      },
    ]);
  });

  it("static local list, unchanged names: re-activates the current listing", async () => {
    const local = [handle("a.eval"), handle("b.eval")];
    const { target, applied } = targetWith(local);

    await syncListing(
      apiWith({
        files: [handle("b.eval"), handle("a.eval")],
        response_type: "full",
      }),
      target
    );

    expect(applied).toEqual([
      {
        listing: local,
        invalidated: [],
        deleted: [],
        persistListing: false,
      },
    ]);
  });

  it("asks the server for changes since the newest local mtime", async () => {
    const local = [handle("a.eval", 10), handle("b.eval", 25)];
    const api = apiWith({ files: [], response_type: "incremental" });
    const { target } = targetWith(local);

    await syncListing(api, target);

    expect(api.get_logs).toHaveBeenCalledWith(25, 2);
  });

  it("a session's first sync asks for the whole listing and prunes what the server no longer lists", async () => {
    const local = [handle("a.eval", 10), handle("moved.eval", 25)];
    // The server answers the empty token with every file; its response type
    // is "incremental" when the dir is empty and the count matches zero.
    const api = apiWith({ files: [], response_type: "incremental" });
    const { target, applied } = targetWith(local, false);

    await syncListing(api, target);

    expect(api.get_logs).toHaveBeenCalledWith(0, 0);
    expect(applied[0]?.deleted).toEqual(["a.eval", "moved.eval"]);
  });

  it("a complete listing mid-session takes a lower server mtime as a change", async () => {
    const local = [handle("restored.eval", 30), handle("gone.eval", 5)];
    const server = [handle("restored.eval", 20)];
    const { target, applied } = targetWith(local);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied[0]?.invalidated).toEqual(["restored.eval"]);
  });

  it("a session's first sync takes a lower server mtime as a change", async () => {
    // Restored from an older copy while no session was watching: keeping the
    // local mtime would leave later syncs asking from a time that never was.
    const local = [handle("restored.eval", 30)];
    const server = [handle("restored.eval", 20)];
    const { target, applied } = targetWith(local, false);

    await syncListing(
      apiWith({ files: server, response_type: "full" }),
      target
    );

    expect(applied[0]?.invalidated).toEqual(["restored.eval"]);
    expect(applied[0]?.listing).toEqual(server);
  });

  it("an unchanged log dated at the epoch is not taken as changed", async () => {
    const files = [handle("epoch.eval", 0), handle("later.eval", 10)];
    const { target, applied } = targetWith(files, false);

    await syncListing(apiWith({ files, response_type: "full" }), target);

    expect(applied[0]?.invalidated).toEqual([]);
  });
});
