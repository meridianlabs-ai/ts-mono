import { StateStorage } from "zustand/middleware";

import type { Event } from "@tsmono/inspect-common/types";

import type { Condition, OrderByModel } from "../query";
import {
  ActiveScansResponse,
  AppConfig,
  CreateValidationSetRequest,
  InvalidationTopic,
  Pagination,
  ProjectConfig,
  ProjectConfigInput,
  Result,
  ScanJobConfig,
  ScannerInput,
  ScannersResponse,
  ScansResponse,
  SearchInputListResponse,
  SearchRequest,
  SearchResponse,
  Status,
  Transcript,
  TranscriptsResponse,
  ValidationCase,
  ValidationCaseRequest,
} from "../types/api-types";

export type ClientStorage = StateStorage;

export type ScalarValue = string | number | boolean | null;

export type InputReferenceReason =
  "not_resolved" | "forbidden" | "not_found" | "too_large" | "unavailable";

export interface InputReferenceError {
  reason: InputReferenceReason;
  message: string;
}

export interface ScanResultDetail {
  input: ScannerInput;
  scanEvents: Event[];
  inputStorage?: "inline" | "reference";
  inputError?: InputReferenceError;
}

export interface SearchResultScope {
  messages?: "all";
  events?: "all";
}

/**
 * Topic versions: maps topic name to timestamp. Partial — a frame carries only
 * the topics whose version the server is reporting.
 */
export type TopicVersions = Partial<Record<InvalidationTopic, string>>;

export interface ScoutApiV2 {
  getConfig(): Promise<AppConfig>;
  getTranscripts(
    transcriptsDir: string,
    filter?: Condition,
    orderBy?: OrderByModel | OrderByModel[],
    pagination?: Pagination
  ): Promise<TranscriptsResponse>;
  hasTranscript(transcriptsDir: string, id: string): Promise<boolean>;
  getTranscript(transcriptsDir: string, id: string): Promise<Transcript>;
  getTranscriptsColumnValues(
    transcriptsDir: string,
    column: string,
    filter: Condition | undefined
  ): Promise<ScalarValue[]>;
  getScans(
    scansDir: string,
    filter?: Condition,
    orderBy?: OrderByModel | OrderByModel[],
    pagination?: Pagination
  ): Promise<ScansResponse>;
  getScansColumnValues(
    scansDir: string,
    column: string,
    filter: Condition | undefined
  ): Promise<ScalarValue[]>;
  getScan(scansDir: string, scanPath: string): Promise<Status>;
  getScannerDataframe(
    scansDir: string,
    scanPath: string,
    scanner: string,
    excludeColumns?: string[]
  ): Promise<ArrayBuffer | Uint8Array>;
  getScannerDataframeDetail(
    scansDir: string,
    scanPath: string,
    scanner: string,
    uuid: string
  ): Promise<ScanResultDetail>;
  getActiveScans(): Promise<ActiveScansResponse>;
  postCode(condition: Condition): Promise<Record<string, string>>;
  getProjectConfig(): Promise<{ config: ProjectConfig; etag: string }>;
  updateProjectConfig(
    config: ProjectConfigInput,
    etag: string | null
  ): Promise<{ config: ProjectConfig; etag: string }>;
  startScan(config: ScanJobConfig): Promise<Status>;
  getScanners(): Promise<ScannersResponse>;
  connectTopicUpdates(
    onUpdate: (topVersions: TopicVersions) => void
  ): () => void;

  // Validation API
  getValidationSets(): Promise<string[]>;
  getValidationCases(uri: string): Promise<ValidationCase[]>;
  getValidationCase(uri: string, caseId: string): Promise<ValidationCase>;
  createValidationSet(request: CreateValidationSetRequest): Promise<string>;
  upsertValidationCase(
    uri: string,
    caseId: string,
    data: ValidationCaseRequest
  ): Promise<ValidationCase>;
  deleteValidationCase(uri: string, caseId: string): Promise<void>;
  deleteValidationSet(uri: string): Promise<void>;
  renameValidationSet(uri: string, newName: string): Promise<string>;

  postSearch(
    transcriptDir: string,
    transcriptId: string,
    request: SearchRequest
  ): Promise<SearchResponse>;
  getSearches(
    searchType: SearchRequest["type"],
    count: number
  ): Promise<SearchInputListResponse>;
  getSearchResult(
    transcriptDir: string,
    transcriptId: string,
    searchId: string,
    scope: SearchResultScope
  ): Promise<Result | null>;

  // Declared as a function-typed property (not a method) because it is passed
  // around as a value (destructured, used as a prop) rather than invoked on the
  // api object; this keeps @typescript-eslint/unbound-method satisfied.
  downloadScan?: (scansDir: string, scanPath: string) => Promise<Blob>;
  // Where to view a transcript whose scan input is stored by reference and
  // could not be shown inline, for hosts that have such a page. The URL is
  // rendered as a link href without validation, so the host must build it from
  // its own routes and encode transcriptId (untrusted row data).
  inputReferenceUrl?: (transcriptId: string) => string | undefined;

  storage: ClientStorage;
  capability: "scans" | "workbench";

  /**
   * True when running against a static bundle (no backend). Mutation methods
   * reject with StaticBundleError; topic updates fire once, then never. UI surfaces
   * should disable scan/config/validation editing.
   */
  readOnly: boolean;
}

export const NoPersistence: ClientStorage = {
  getItem: (): string | null => {
    return null;
  },
  setItem: (): void => {},
  removeItem: (): void => {},
};
