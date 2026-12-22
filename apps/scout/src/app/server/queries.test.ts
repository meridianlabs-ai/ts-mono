// @vitest-environment jsdom
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryObserver,
  skipToken,
} from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { encodeBase64Url } from "@tsmono/util";

import { apiScoutServer } from "../../api/api-scout-server";
import { server } from "../../test/setup-msw";
import type {
  InputReferenceError,
  ScannerInputResponse,
} from "../../types/api-types";

import {
  isInvalidationTopic,
  projectConfigQuery,
  scanDataframeDetailQuery,
  scanQuery,
  topicQueries,
  topicTag,
  transcriptsByIdsQuery,
} from "./queries";

const api = apiScoutServer();

describe("topic tags", () => {
  it("topicQueries matches only queries carrying the topic's tag", () => {
    const queryClient = new QueryClient();
    const cache = queryClient.getQueryCache();
    for (const queryKey of [
      scanQuery(api, { scansDir: "/scans", scanPath: "a.scan" }).queryKey,
      projectConfigQuery(api).queryKey,
      ["untagged", "/dir"],
    ]) {
      cache.build(queryClient, { queryKey });
    }

    const keysFor = (topic: "scans" | "project-config" | "transcripts") =>
      cache.findAll(topicQueries(topic)).map((q) => q.queryKey[0]);

    expect(keysFor("scans")).toEqual(["scan"]);
    expect(keysFor("project-config")).toEqual(["project-config"]);
    expect(keysFor("transcripts")).toEqual([]);
  });

  it("isInvalidationTopic accepts only topics this client tags", () => {
    expect(isInvalidationTopic("scans")).toBe(true);
    expect(isInvalidationTopic("project-config")).toBe(true);
    expect(isInvalidationTopic("future-topic")).toBe(false);
    expect(topicTag("scans")).toBe("scans-inv");
  });
});

describe("transcriptsByIdsQuery", () => {
  it("keys the same id set identically regardless of order", () => {
    const a = transcriptsByIdsQuery(api, "/t", ["b", "a"]).queryKey;
    const b = transcriptsByIdsQuery(api, "/t", ["a", "b"]).queryKey;
    expect(a).toEqual(b);
    expect(a).toContain(topicTag("transcripts"));
  });

  it("is disabled without a directory or ids", () => {
    expect(transcriptsByIdsQuery(api, undefined, ["a"]).queryFn).toBe(
      skipToken
    );
    expect(transcriptsByIdsQuery(api, "/t", []).queryFn).toBe(skipToken);
  });
});

describe("scanDataframeDetailQuery", () => {
  const params = {
    scansDir: "/scans",
    scanPath: "a.scan",
    scanner: "s",
    uuid: "u",
  };
  const detailUrl = `/api/v2/scans/${encodeBase64Url(params.scansDir)}/${encodeBase64Url(params.scanPath)}/s/u`;
  type DetailResponse = ScannerInputResponse & {
    input_storage?: unknown;
    scan_events?: unknown;
  };

  it("is not keyed on the scans topic: a written row never changes", () => {
    const { queryKey } = scanDataframeDetailQuery(api, params);
    expect(queryKey).not.toContain(topicTag("scans"));
  });

  it("keeps resolved inputs and deterministic input errors fresh, but refetches changeable ones", async () => {
    type WireDetailResponse = Omit<DetailResponse, "input_error"> & {
      input_error?: { reason: string; message: string } | null;
    };
    const fetchTwice = async (response: WireDetailResponse) => {
      let requests = 0;
      server.use(
        http.get(detailUrl, () => {
          requests++;
          return HttpResponse.json<WireDetailResponse>(response);
        })
      );
      // Built after MSW patched fetch, unlike the module-level api.
      const query = scanDataframeDetailQuery(apiScoutServer(), params);
      const queryClient = new QueryClient();
      await queryClient.query(query);
      await queryClient.query(query);
      return requests;
    };
    const row: DetailResponse = {
      input: null,
      input_type: "transcript",
      input_data: null,
      input_storage: "reference",
      scan_events: [],
    };

    expect(
      await fetchTwice({
        ...row,
        input: {
          transcript_id: "t-1",
          messages: [],
          events: [],
          timelines: [],
          metadata: {},
        },
      })
    ).toBe(1);

    const permanentReasons: InputReferenceError["reason"][] = [
      "not_resolved",
      "too_large",
    ];
    for (const reason of permanentReasons) {
      expect(
        await fetchTwice({
          ...row,
          input_error: { reason, message: `Permanent failure: ${reason}` },
        }),
        `reason ${reason} should stay fresh`
      ).toBe(1);
    }

    const refetchableReasons: string[] = [
      "unavailable",
      "forbidden",
      "not_found",
      "future_reason",
    ];
    for (const reason of refetchableReasons) {
      expect(
        await fetchTwice({
          ...row,
          input_error: { reason, message: `Refetchable failure: ${reason}` },
        }),
        `reason ${reason} should refetch on revisit`
      ).toBe(2);
    }
  });

  it.each([
    ["window focus", (focused: boolean) => focusManager.setFocused(focused)],
    ["reconnect", (online: boolean) => onlineManager.setOnline(online)],
  ])("refetches only the transport failure on %s", async (_, setActive) => {
    const row: DetailResponse = {
      input: null,
      input_type: "transcript",
      input_data: null,
      scan_events: [],
    };
    let resolutionRequests = 0;
    let transportRequests = 0;
    server.use(
      http.get(detailUrl, () => {
        resolutionRequests++;
        return HttpResponse.json<DetailResponse>({
          ...row,
          input_storage: "reference",
          input_error: {
            reason: "unavailable",
            message: "Timed out reading the sample.",
          },
        });
      }),
      http.get(`${detailUrl}-transport`, () =>
        ++transportRequests === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json<DetailResponse>(row)
      )
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const serverApi = apiScoutServer();
    const unresolved = new QueryObserver(
      client,
      scanDataframeDetailQuery(serverApi, params)
    );
    const transport = new QueryObserver(
      client,
      scanDataframeDetailQuery(serverApi, {
        ...params,
        uuid: `${params.uuid}-transport`,
      })
    );
    const wasOnline = onlineManager.isOnline();
    client.mount();
    const stopUnresolved = unresolved.subscribe(() => undefined);
    const stopTransport = transport.subscribe(() => undefined);
    try {
      await vi.waitFor(() => {
        expect(unresolved.getCurrentResult().isSuccess).toBe(true);
        expect(transport.getCurrentResult().isError).toBe(true);
      });
      expect(unresolved.getCurrentResult().isStale).toBe(true);

      setActive(false);
      setActive(true);

      // The successful refetch proves the client has handled the event.
      await vi.waitFor(() => {
        expect(transport.getCurrentResult().isSuccess).toBe(true);
      });
      expect(transportRequests).toBe(2);
      expect(resolutionRequests).toBe(1);
      expect(client.isFetching()).toBe(0);
    } finally {
      stopTransport();
      stopUnresolved();
      client.unmount();
      focusManager.setFocused(undefined);
      onlineManager.setOnline(wasOnline);
    }
  });
});
