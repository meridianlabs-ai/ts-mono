// @vitest-environment jsdom
import { http, HttpResponse } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ApiError, encodeBase64Url } from "@tsmono/util";

import { createStatus, createTranscriptInfo } from "../../test/objectFactories";
import { server } from "../../test/setup-msw";
import { setupZstdCompress } from "../../test/zstd";
import type { TranscriptInfo } from "../../types/api-types";

import { apiScoutStatic, StaticBundleError } from "./api-scout-static";
import type { BundleManifest } from "./bundle-format";

let compress: (data: unknown) => ArrayBuffer;

beforeAll(async () => {
  compress = await setupZstdCompress();
});

const baseUrl = "/bundle/api";

const manifest: BundleManifest = {
  format: "scout-static-bundle",
  version: 1,
  transcripts: {
    dir: "/transcripts",
    id_column: "transcript_id",
    row_count: 1,
    default_order: { column: "date", direction: "DESC" },
    shards: [
      {
        path: "transcripts/catalog/shard-0.json.zst",
        row_count: 1,
        min: "2026-01-01",
        max: "2026-01-01",
      },
    ],
  },
  scans: {
    dir: "/scans",
    id_column: "scan_id",
    row_count: 0,
    default_order: { column: "timestamp", direction: "DESC" },
    shards: [],
  },
};

const info = createTranscriptInfo({
  transcript_id: "t1",
  model: "gpt-4",
  date: "2026-01-01",
});

const useManifest = (m: BundleManifest) =>
  server.use(http.get(`${baseUrl}/manifest.json`, () => HttpResponse.json(m)));

describe("apiScoutStatic", () => {
  beforeEach(() => useManifest(manifest));

  it("reports readOnly and workbench capability", () => {
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    expect(api.readOnly).toBe(true);
    expect(api.capability).toBe("workbench");
  });

  it("rejects manifests from a newer format version", async () => {
    useManifest({ ...manifest, version: 99 });
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(api.getTranscripts("/transcripts")).rejects.toThrow(
      /Unsupported bundle manifest/
    );
  });

  it("retries the manifest fetch after a transient failure", async () => {
    let attempts = 0;
    server.use(
      http.get(`${baseUrl}/manifest.json`, () => {
        attempts++;
        if (attempts === 1) {
          return HttpResponse.text("boom", { status: 500 });
        }
        return HttpResponse.json(manifest);
      }),
      http.get(`${baseUrl}/transcripts/catalog/shard-0.json.zst`, () =>
        HttpResponse.arrayBuffer(compress([info]))
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(api.getTranscripts("/transcripts")).rejects.toThrow(/500/);
    // rejection must not be cached: the retry refetches the manifest
    const result = await api.getTranscripts("/transcripts");
    expect(result.total_count).toBe(1);
    expect(attempts).toBe(2);
  });

  it("lists transcripts from catalog shards", async () => {
    useManifest(manifest);
    server.use(
      http.get(`${baseUrl}/transcripts/catalog/shard-0.json.zst`, () =>
        HttpResponse.arrayBuffer(compress([info]))
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const result = await api.getTranscripts("/transcripts");
    expect(result.total_count).toBe(1);
    expect(result.items[0]).toMatchObject({ transcript_id: "t1" });
  });

  it("reads a transcript from its combined .json.zst item file", async () => {
    server.use(
      http.get(`${baseUrl}/transcripts/items/t1.json.zst`, () =>
        HttpResponse.arrayBuffer(
          compress({
            info,
            messages: [
              {
                role: "user",
                content: `attachment://${"a".repeat(64)}`,
              },
            ],
            events: [],
            timelines: [],
            attachments: { ["a".repeat(64)]: "hello" },
          })
        )
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const transcript = await api.getTranscript("/transcripts", "t1");
    expect(transcript.transcript_id).toBe("t1");
    expect(transcript.model).toBe("gpt-4");
    expect(transcript.messages[0]).toMatchObject({ content: "hello" });
  });

  it("normalizes a transcript written without newer fields", async () => {
    const oldInfo: Omit<TranscriptInfo, "metadata"> = {
      transcript_id: "t1",
      model: "gpt-4",
    };
    server.use(
      http.get(`${baseUrl}/transcripts/items/t1.json.zst`, () =>
        HttpResponse.arrayBuffer(compress({ info: oldInfo, messages: [] }))
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const transcript = await api.getTranscript("/transcripts", "t1");
    expect(transcript.metadata).toEqual({});
    expect(transcript.events).toEqual([]);
    expect(transcript.timelines).toEqual([]);
  });

  it("lists nothing for a catalog the bundle doesn't include", async () => {
    const { scans: _scans, ...transcriptsOnly } = manifest;
    useManifest(transcriptsOnly);
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    expect(await api.getScans("/scans")).toEqual({
      items: [],
      total_count: 0,
      next_cursor: null,
    });
    expect(
      await api.getScansColumnValues("/scans", "model", undefined)
    ).toEqual([]);
  });

  it("percent-encodes the transcript item name", async () => {
    server.use(
      http.head(`${baseUrl}/transcripts/items/:file`, ({ params }) =>
        params["file"] === "run#12.json.zst"
          ? new HttpResponse(null, { status: 200 })
          : new HttpResponse(null, { status: 404 })
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    expect(await api.hasTranscript("/transcripts", "run#12")).toBe(true);
  });

  it("reports a missing transcript but rejects other probe failures", async () => {
    server.use(
      http.head(
        `${baseUrl}/transcripts/items/gone.json.zst`,
        () => new HttpResponse(null, { status: 404 })
      ),
      // S3 answers 403 for a missing key when listing isn't allowed.
      http.head(
        `${baseUrl}/transcripts/items/denied.json.zst`,
        () => new HttpResponse(null, { status: 403 })
      ),
      http.head(
        `${baseUrl}/transcripts/items/busy.json.zst`,
        () => new HttpResponse(null, { status: 503 })
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    expect(await api.hasTranscript("/transcripts", "gone")).toBe(false);
    expect(await api.hasTranscript("/transcripts", "denied")).toBe(false);
    await expect(api.hasTranscript("/transcripts", "busy")).rejects.toThrow(
      /503/
    );
  });

  it("rejects detail reads from an unsupported bundle version", async () => {
    useManifest({ ...manifest, version: 99 });
    server.use(
      http.get(`${baseUrl}/transcripts/items/t1.json.zst`, () =>
        HttpResponse.arrayBuffer(compress({ info, messages: [] }))
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(api.getTranscript("/transcripts", "t1")).rejects.toThrow(
      /Unsupported bundle manifest/
    );
  });

  it("fails a missing item with a non-retryable ApiError", async () => {
    server.use(
      http.get(
        `${baseUrl}/transcripts/items/missing.json.zst`,
        () => new HttpResponse(null, { status: 404 })
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const error: unknown = await api
      .getTranscript("/transcripts", "missing")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404 });
  });

  it("sanitizes path separators in transcript item ids", async () => {
    server.use(
      http.get(`${baseUrl}/transcripts/items/a_b_c.json.zst`, () =>
        HttpResponse.arrayBuffer(
          compress({
            info: { ...info, transcript_id: "a/b\\c" },
            messages: [],
            events: [],
            timelines: [],
          })
        )
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const transcript = await api.getTranscript("/transcripts", "a/b\\c");
    expect(transcript.transcript_id).toBe("a/b\\c");
  });

  it("answers hasTranscript with a HEAD probe", async () => {
    server.use(
      http.head(`${baseUrl}/transcripts/items/t1.json.zst`, () =>
        HttpResponse.text("")
      ),
      http.head(`${baseUrl}/transcripts/items/nope.json.zst`, () =>
        HttpResponse.text("", { status: 404 })
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(api.hasTranscript("/transcripts", "t1")).resolves.toBe(true);
    await expect(api.hasTranscript("/transcripts", "nope")).resolves.toBe(
      false
    );
  });

  it("reads scan status from the base64url-encoded scan path", async () => {
    const scanPath = "scans/2026-01-01T00-00-00/scan.json";
    server.use(
      http.get(
        `${baseUrl}/scans/items/${encodeBase64Url(scanPath)}/status.json`,
        () => HttpResponse.json(createStatus({ complete: true }))
      )
    );
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const status = await api.getScan("/scans", scanPath);
    expect(status).toMatchObject({ complete: true });
  });

  const readDetail = async (row: object) => {
    const scanPath = "scans/test";
    server.use(
      http.get(
        `${baseUrl}/scans/items/${encodeBase64Url(scanPath)}/details/scanner/uuid.json.zst`,
        () => HttpResponse.arrayBuffer(compress(row))
      )
    );
    return apiScoutStatic({ bundleBaseUrl: baseUrl }).getScannerDataframeDetail(
      "/scans",
      scanPath,
      "scanner",
      "uuid"
    );
  };

  it("reads copied details from bundles without reference fields", async () => {
    const input = {
      input_type: "message",
      input: { role: "user", content: "hello" },
    };
    const detail = await readDetail(input);
    expect(detail).toEqual({ input, scanEvents: [] });
  });

  it("retains message and call pools from copied event lists", async () => {
    const model = {
      event: "model",
      model: "m",
      input: [],
      input_refs: [[0, 1]],
      call: { request: {}, call_refs: [[0, 1]] },
    };
    const input_data = {
      messages: [{ role: "user", content: "hello" }],
      calls: ["request"],
    };
    const detail = await readDetail({
      input_type: "events",
      input: [model],
      input_data,
    });

    expect(detail.input.input).toMatchObject([model]);
    expect(detail.input.eventsData).toEqual(input_data);
  });

  it("preserves the offline reference notice and scanner events", async () => {
    const inputError = {
      reason: "not_resolved",
      message: "This bundle does not include the referenced input.",
    };
    const detail = await readDetail({
      input_type: "events",
      input: null,
      input_data: null,
      input_storage: "reference",
      input_error: inputError,
      scan_events: [{ event: "step", action: "begin", name: "solve" }],
    });
    expect(detail).toMatchObject({
      input: { input_type: "events", input: null },
      inputStorage: "reference",
      inputError,
      scanEvents: [{ event: "step", working_start: 0 }],
    });
  });

  it("rejects mutations with StaticBundleError", async () => {
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(
      api.renameValidationSet("uri", "renamed")
    ).rejects.toBeInstanceOf(StaticBundleError);
    await expect(api.deleteValidationSet("uri")).rejects.toBeInstanceOf(
      StaticBundleError
    );
  });

  it("emits one initial topic update to unblock app readiness", async () => {
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const updates: unknown[] = [];
    api.connectTopicUpdates((topicVersions) => updates.push(topicVersions));
    expect(updates).toEqual([]);
    await Promise.resolve();
    expect(updates).toEqual([
      { "project-config": "static", scans: "static", transcripts: "static" },
    ]);
  });

  it("does not emit the initial topic update after unsubscribing", async () => {
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    const updates: unknown[] = [];
    const unsubscribe = api.connectTopicUpdates((topicVersions) =>
      updates.push(topicVersions)
    );
    unsubscribe();
    await Promise.resolve();
    expect(updates).toEqual([]);
  });

  it("serves empty search and validation listings", async () => {
    const api = apiScoutStatic({ bundleBaseUrl: baseUrl });
    await expect(api.getSearches("grep", 10)).resolves.toEqual({ items: [] });
    await expect(api.getValidationSets()).resolves.toEqual([]);
  });
});
