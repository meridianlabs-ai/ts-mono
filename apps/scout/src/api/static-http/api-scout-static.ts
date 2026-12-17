import { normalizeEvents } from "@tsmono/inspect-common/normalize";
import { encodeBase64Url } from "@tsmono/util";

import type { Condition, OrderByModel } from "../../query";
import {
  ActiveScansResponse,
  AppConfig,
  Pagination,
  ProjectConfig,
  Result,
  ScannerInputResponse,
  ScannersResponse,
  ScanRow,
  ScansResponse,
  SearchInputListResponse,
  Status,
  Transcript,
  TranscriptInfo,
  TranscriptsResponse,
  ValidationCase,
} from "../../types/api-types";
import {
  NoPersistence,
  ScalarValue,
  ScanResultDetail,
  ScoutApiV2,
  TopicVersions,
} from "../api";
import { resolveAttachments } from "../attachmentsHelpers";
import { expandInputEvents } from "../expandInputEvents";
import {
  normalizeStatus,
  normalizeTranscript,
  type WireMessagesEvents,
  type WireStatus,
  type WireTranscriptInfo,
} from "../normalize";

import type { BundleManifest, CatalogManifest } from "./bundle-format";
import { kBundleFormatName, kBundleFormatVersion } from "./bundle-format";
import { StaticCatalog } from "./catalog";
import {
  fetchBytes,
  fetchJson,
  fetchJsonZst,
  joinUrl,
  urlExists,
} from "./fetch";

export class StaticBundleError extends Error {
  constructor(operation: string) {
    super(
      `'${operation}' is not available in static bundle mode (read-only snapshot).`
    );
    this.name = "StaticBundleError";
  }
}

export interface StaticBundleContext {
  /** Base URL of the bundle's `api/` directory. Defaults to `./api`. */
  bundleBaseUrl?: string;
}

/** Combined per-transcript file: listing info plus full content. */
type TranscriptFile = WireMessagesEvents & { info: WireTranscriptInfo };

type ScanDetailFile = ScannerInputResponse & {
  scan_events?: unknown;
  input_storage?: ScanResultDetail["inputStorage"] | null;
};

const unsupported = <T>(op: string): Promise<T> =>
  Promise.reject(new StaticBundleError(op));

/** Mirror the Python bundler's filesystem-safe transcript id encoding. */
const sanitizeTranscriptId = (id: string): string => id.replace(/[/\\]/g, "_");

/** Constant topic versions for the one-and-only static bundle "update". */
const kStaticTopicVersions: TopicVersions = {
  "project-config": "static",
  scans: "static",
  transcripts: "static",
};

const kEmptyCatalogs: Record<"transcripts" | "scans", CatalogManifest> = {
  transcripts: {
    dir: "",
    id_column: "transcript_id",
    row_count: 0,
    default_order: { column: "date", direction: "DESC" },
    shards: [],
  },
  scans: {
    dir: "",
    id_column: "scan_id",
    row_count: 0,
    default_order: { column: "timestamp", direction: "DESC" },
    shards: [],
  },
};

export const apiScoutStatic = (
  context: StaticBundleContext = {}
): ScoutApiV2 => {
  const baseUrl = context.bundleBaseUrl ?? "./api";

  let manifestPromise: Promise<BundleManifest> | undefined;
  const getManifest = (): Promise<BundleManifest> => {
    if (!manifestPromise) {
      manifestPromise = fetchJson<BundleManifest>(
        joinUrl(baseUrl, "manifest.json")
      )
        .then((manifest) => {
          if (
            manifest.format !== kBundleFormatName ||
            manifest.version > kBundleFormatVersion
          ) {
            throw new Error(
              `Unsupported bundle manifest (format=${manifest.format}, ` +
                `version=${manifest.version}); this viewer supports ` +
                `${kBundleFormatName} <= ${kBundleFormatVersion}.`
            );
          }
          return manifest;
        })
        .catch((err: unknown) => {
          // Evict on failure so a transient fetch error isn't cached forever;
          // an unsupported-version rejection will simply recur on retry.
          manifestPromise = undefined;
          throw err;
        });
    }
    return manifestPromise;
  };

  // Both sections are optional; a missing one lists nothing, as the live
  // server does for a missing directory.
  const catalogSection = async (
    kind: "transcripts" | "scans"
  ): Promise<CatalogManifest> =>
    (await getManifest())[kind] ?? kEmptyCatalogs[kind];
  let transcriptsCatalog: Promise<StaticCatalog<TranscriptInfo>> | undefined;
  const getTranscriptsCatalog = (): Promise<StaticCatalog<TranscriptInfo>> =>
    (transcriptsCatalog ??= catalogSection("transcripts").then(
      (section) => new StaticCatalog<TranscriptInfo>(baseUrl, section)
    )).catch((err: unknown) => {
      transcriptsCatalog = undefined;
      throw err;
    });
  let scansCatalog: Promise<StaticCatalog<ScanRow>> | undefined;
  const getScansCatalog = (): Promise<StaticCatalog<ScanRow>> =>
    (scansCatalog ??= catalogSection("scans").then(
      (section) => new StaticCatalog<ScanRow>(baseUrl, section)
    )).catch((err: unknown) => {
      scansCatalog = undefined;
      throw err;
    });

  const transcriptUrl = (id: string): string =>
    joinUrl(
      baseUrl,
      "transcripts",
      "items",
      encodeURIComponent(`${sanitizeTranscriptId(id)}.json.zst`)
    );

  const scanUrl = (scanPath: string, ...parts: string[]): string =>
    joinUrl(baseUrl, "scans", "items", encodeBase64Url(scanPath), ...parts);

  return {
    readOnly: true,
    capability: "workbench",

    getConfig: (): Promise<AppConfig> =>
      fetchJson<AppConfig>(joinUrl(baseUrl, "config.json")),

    getScanners: (): Promise<ScannersResponse> =>
      fetchJson<ScannersResponse>(joinUrl(baseUrl, "scanners.json")).catch(
        () => ({ items: [] })
      ),

    getProjectConfig: (): Promise<{ config: ProjectConfig; etag: string }> =>
      fetchJson<ProjectConfig>(joinUrl(baseUrl, "project-config.json")).then(
        (config) => ({ config, etag: "" })
      ),

    getActiveScans: (): Promise<ActiveScansResponse> =>
      Promise.resolve({ items: {} }),

    // Nothing changes in a static snapshot, so no invalidations are ever
    // signaled — but the app gates rendering on the first update, so emit
    // one constant snapshot of versions to unblock it.
    connectTopicUpdates: (
      onUpdate: (topVersions: TopicVersions) => void
    ): (() => void) => {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          onUpdate(kStaticTopicVersions);
        }
      });
      return () => {
        cancelled = true;
      };
    },

    // --- Listings (filter/sort/paginate applied client-side) ---

    getTranscripts: async (
      _transcriptsDir: string,
      filter?: Condition,
      orderBy?: OrderByModel | OrderByModel[],
      pagination?: Pagination
    ): Promise<TranscriptsResponse> => {
      const catalog = await getTranscriptsCatalog();
      return catalog.query(filter, orderBy, pagination);
    },

    getScans: async (
      _scansDir: string,
      filter?: Condition,
      orderBy?: OrderByModel | OrderByModel[],
      pagination?: Pagination
    ): Promise<ScansResponse> => {
      const catalog = await getScansCatalog();
      return catalog.query(filter, orderBy, pagination);
    },

    getTranscriptsColumnValues: async (
      _transcriptsDir: string,
      column: string,
      filter: Condition | undefined
    ): Promise<ScalarValue[]> =>
      (await getTranscriptsCatalog()).distinct(column, filter),

    getScansColumnValues: async (
      _scansDir: string,
      column: string,
      filter: Condition | undefined
    ): Promise<ScalarValue[]> =>
      (await getScansCatalog()).distinct(column, filter),

    // --- Single-item reads (O(1); no catalog load) ---
    // Each checks the cached manifest first, so a deep link into a newer
    // bundle reports the version instead of misreading its files.

    hasTranscript: async (
      _transcriptsDir: string,
      id: string
    ): Promise<boolean> => {
      await getManifest();
      return urlExists(transcriptUrl(id));
    },

    getTranscript: async (
      _transcriptsDir: string,
      id: string
    ): Promise<Transcript> => {
      await getManifest();
      const parsed = await fetchJsonZst<TranscriptFile>(transcriptUrl(id));

      // Boundary normalization (#555), as the live client does: bundled
      // transcripts come from logs written by many inspect versions.
      const transcript = normalizeTranscript(
        {
          ...parsed.info,
          messages: parsed.messages,
          events: parsed.events,
          timelines: parsed.timelines,
        },
        parsed.events_data
      );

      const { attachments } = parsed;
      return attachments && Object.keys(attachments).length > 0
        ? {
            ...transcript,
            messages: resolveAttachments(transcript.messages, attachments),
            events: resolveAttachments(transcript.events, attachments),
          }
        : transcript;
    },

    getScan: async (_scansDir: string, scanPath: string): Promise<Status> => {
      await getManifest();
      return normalizeStatus(
        await fetchJson<WireStatus>(scanUrl(scanPath, "status.json"))
      );
    },

    getScannerDataframe: async (
      _scansDir: string,
      scanPath: string,
      scanner: string
    ): Promise<ArrayBuffer> => {
      await getManifest();
      return fetchBytes(
        scanUrl(scanPath, "scanners", `${encodeURIComponent(scanner)}.arrow`)
      );
    },

    getScannerDataframeDetail: async (
      _scansDir: string,
      scanPath: string,
      scanner: string,
      uuid: string
    ): Promise<ScanResultDetail> => {
      await getManifest();
      const parsed = await fetchJsonZst<ScanDetailFile>(
        scanUrl(
          scanPath,
          "details",
          encodeURIComponent(scanner),
          `${encodeURIComponent(uuid)}.json.zst`
        )
      );
      return {
        input: {
          input_type: parsed.input_type,
          input: expandInputEvents(
            parsed.input,
            parsed.input_type,
            parsed.input_data
          ),
        },
        scanEvents: normalizeEvents(parsed.scan_events),
        inputStorage: parsed.input_storage ?? undefined,
        inputError: parsed.input_error ?? undefined,
      };
    },

    // --- Search / validation: hidden in static bundles ---

    getSearches: (): Promise<SearchInputListResponse> =>
      Promise.resolve({ items: [] }),

    getSearchResult: (): Promise<Result | null> => Promise.resolve(null),

    getValidationSets: (): Promise<string[]> => Promise.resolve([]),

    getValidationCases: (): Promise<ValidationCase[]> => Promise.resolve([]),

    getValidationCase: (): Promise<ValidationCase> =>
      unsupported("getValidationCase"),

    // --- Mutation methods: always throw in static mode ---

    postCode: () => unsupported("postCode"),
    updateProjectConfig: () => unsupported("updateProjectConfig"),
    startScan: () => unsupported("startScan"),
    createValidationSet: () => unsupported("createValidationSet"),
    upsertValidationCase: () => unsupported("upsertValidationCase"),
    deleteValidationCase: () => unsupported("deleteValidationCase"),
    deleteValidationSet: () => unsupported("deleteValidationSet"),
    renameValidationSet: () => unsupported("renameValidationSet"),
    postSearch: () => unsupported("postSearch"),

    storage: NoPersistence,
  };
};
