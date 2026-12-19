// @vitest-environment jsdom
import { QueryClient, QueryObserver, skipToken } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { encodeBase64Url } from "@tsmono/util";

import { apiScoutServer } from "../../api/api-scout-server";
import { server } from "../../test/setup-msw";
import type { ScannerInputResponse } from "../../types/api-types";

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

  it("keeps a resolved input fresh but refetches one that failed to resolve", async () => {
    const fetchTwice = async (response: Record<string, unknown>) => {
      let requests = 0;
      server.use(
        http.get(detailUrl, () => {
          requests++;
          return HttpResponse.json(response);
        })
      );
      // Built after MSW patched fetch, unlike the module-level api.
      const query = scanDataframeDetailQuery(apiScoutServer(), params);
      const queryClient = new QueryClient();
      await queryClient.query(query);
      await queryClient.query(query);
      return requests;
    };
    const row = {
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
    expect(
      await fetchTwice({
        ...row,
        input: null,
        input_error: {
          reason: "unavailable",
          message: "Timed out reading the sample.",
        },
      })
    ).toBe(2);
  });

  it("does not refetch a failed resolution on window focus or reconnect", async () => {
    let requests = 0;
    server.use(
      http.get(detailUrl, () => {
        requests++;
        return HttpResponse.json<DetailResponse>({
          input: null,
          input_type: "transcript",
          input_data: null,
          input_storage: "reference",
          scan_events: [],
          input_error: { reason: "too_large", message: "Too large." },
        });
      })
    );
    const queryClient = new QueryClient();
    const observer = new QueryObserver(
      queryClient,
      scanDataframeDetailQuery(apiScoutServer(), params)
    );
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().isSuccess).toBe(true);
    });
    // Stale, so only the two options keep it from being fetched again.
    expect(observer.getCurrentResult().isStale).toBe(true);

    // What the focus and online managers run on every shown query.
    queryClient.getQueryCache().onFocus();
    queryClient.getQueryCache().onOnline();

    expect(queryClient.isFetching()).toBe(0);
    expect(requests).toBe(1);
    unsubscribe();
  });

  it.each([
    [
      "window focus",
      (queryClient: QueryClient) => queryClient.getQueryCache().onFocus(),
    ],
    [
      "reconnect",
      (queryClient: QueryClient) => queryClient.getQueryCache().onOnline(),
    ],
  ])("refetches a request that failed on %s", async (_, trigger) => {
    let healthy = false;
    server.use(
      http.get(detailUrl, () =>
        healthy
          ? HttpResponse.json<DetailResponse>({
              input: null,
              input_type: "transcript",
              input_data: null,
              scan_events: [],
            })
          : new HttpResponse(null, { status: 503 })
      )
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const observer = new QueryObserver(
      queryClient,
      scanDataframeDetailQuery(apiScoutServer(), params)
    );
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().isError).toBe(true);
    });

    healthy = true;
    trigger(queryClient);

    await vi.waitFor(() => {
      expect(observer.getCurrentResult().isSuccess).toBe(true);
    });
    unsubscribe();
  });
});
