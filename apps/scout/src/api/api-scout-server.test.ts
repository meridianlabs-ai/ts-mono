import { afterEach, describe, expect, it, vi } from "vitest";

import { apiScoutServer } from "./api-scout-server";

describe("connectTopicUpdates (polling)", () => {
  let disconnect: (() => void) | undefined;

  afterEach(() => {
    disconnect?.();
    disconnect = undefined;
    vi.restoreAllMocks();
  });

  const connect = (body: string, status = 200) => {
    const onUpdate = vi.fn();
    let fetchCalls = 0;
    const customFetch: typeof fetch = () => {
      fetchCalls++;
      return Promise.resolve(new Response(body, { status }));
    };
    const api = apiScoutServer({ customFetch, disableSSE: true });
    disconnect = api.connectTopicUpdates(onUpdate);
    return { onUpdate, polled: () => fetchCalls > 0 };
  };

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("extracts recognized topic versions from a frame", async () => {
    const { onUpdate } = connect(
      JSON.stringify({ scans: "t1", "future-topic": "x", transcripts: 3 })
    );
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate).toHaveBeenCalledWith({ scans: "t1" });
  });

  it("counts any parseable JSON body as an update (marks connection live)", async () => {
    const { onUpdate } = connect("null");
    await vi.waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate).toHaveBeenCalledWith({});
  });

  it("ignores an error response even when its body is parseable JSON", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { onUpdate, polled } = connect(
      JSON.stringify({ detail: "Not Found" }),
      404
    );
    await vi.waitFor(() => expect(polled()).toBe(true));
    await flush();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
  });

  it("ignores an unparseable body", async () => {
    const { onUpdate, polled } = connect("not json");
    await vi.waitFor(() => expect(polled()).toBe(true));
    await flush();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("getTranscript", () => {
  it("resolves whole-value attachment refs of any id length", async () => {
    const customFetch: typeof fetch = (input) =>
      Promise.resolve(
        (input instanceof Request ? input.url : input.toString()).endsWith(
          "/messages-events"
        )
          ? Response.json({
              messages: [
                { role: "user", content: "attachment://0" },
                { role: "user", content: "see attachment://0 here" },
              ],
              events: [],
              attachments: { "0": "hello" },
            })
          : Response.json({ transcript_id: "t1", metadata: {} })
      );
    const api = apiScoutServer({ customFetch, disableSSE: true });

    const transcript = await api.getTranscript("/transcripts", "t1");

    expect(transcript.messages.map((m) => m.content)).toEqual([
      "hello",
      "see attachment://0 here",
    ]);
  });
});

describe("getScannerDataframeDetail", () => {
  it.each([undefined, null, "invalid"])(
    "normalizes a %j calls pool to an empty list",
    async (calls) => {
      const api = apiScoutServer({
        customFetch: () =>
          Promise.resolve(
            Response.json({
              input_type: "events",
              input: [],
              input_data: { messages: [], calls },
            })
          ),
        disableSSE: true,
      });
      const { input } = await api.getScannerDataframeDetail(
        "scans",
        "scan",
        "scanner",
        "uuid"
      );
      expect(input.eventsData).toEqual({ messages: [], calls: [] });
    }
  );

  it("keeps pool indices aligned when a malformed message is discarded", async () => {
    const api = apiScoutServer({
      customFetch: () =>
        Promise.resolve(
          Response.json({
            input_type: "event",
            input: {
              event: "model",
              model: "m",
              input: [],
              input_refs: [
                [1, 2],
                [-3, 3],
                [-1.5, 3],
              ],
            },
            input_data: {
              messages: [
                null,
                { role: "user", content: "A" },
                { role: "user", content: "B" },
              ],
              calls: [],
            },
          })
        ),
      disableSSE: true,
    });
    const { input } = await api.getScannerDataframeDetail(
      "scans",
      "scan",
      "scanner",
      "uuid"
    );
    expect(input.input).toMatchObject({
      input_refs: [
        [0, 1],
        [0, 2],
        [-1.5, 2],
      ],
    });
    expect(
      input.eventsData?.messages.map((message) => message.content)
    ).toEqual(["A", "B"]);
  });

  it.each(["inline", "reference"])(
    "keeps %s inputs pooled and resolves attachments",
    async (storage) => {
      const model = {
        event: "model",
        model: "m",
        input: [],
        input_refs: [[0, 1]],
        call: { request: {}, call_refs: [[0, 1]], call_key: "contents" },
      };
      const api = apiScoutServer({
        customFetch: () =>
          Promise.resolve(
            Response.json({
              input_type: "transcript",
              input: { transcript_id: "t1", events: [model] },
              input_storage: storage,
              input_data: {
                messages: [
                  { role: "user", content: [{ text: "attachment://text" }] },
                ],
                calls: [{ contents: "attachment://text" }],
                attachments: { text: "hello" },
              },
            })
          ),
        disableSSE: true,
      });

      const detail = await api.getScannerDataframeDetail(
        "scans",
        "scan",
        "scanner",
        "uuid"
      );
      expect(detail.inputStorage).toBe(storage);
      expect(detail.input.input).toMatchObject({ events: [model] });
      expect(detail.input.eventsData).toEqual({
        messages: [
          { role: "user", content: [{ type: "text", text: "hello" }] },
        ],
        calls: [{ contents: "hello" }],
      });
    }
  );
});
