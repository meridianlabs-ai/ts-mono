import type { NetworkFixture } from "@msw/playwright";
import { from } from "arquero";
import { http, HttpResponse } from "msw";

import { encodeBase64Url } from "@tsmono/util";

import type { ScannerInputResponse, Status } from "../../src/types/api-types";

import { createStatus } from "./test-data";

export const scanResultsRoute = (scanner: string) =>
  `/#/scan/${encodeBase64Url("/home/test/project/.scans")}/scan_id=aBcDeFgHiJkLmNoPqRsTuV?scanner=${scanner}`;

export function createScanResultRow(
  uuid: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    uuid,
    identifier: uuid,
    transcript_id: `transcript-${uuid}`,
    value: true,
    value_type: "boolean",
    explanation: `${uuid} explanation`,
    metadata: "{}",
    transcript_metadata: "{}",
    message_references: "[]",
    event_references: "[]",
    // arquero takes its columns from the first row, so a column one row
    // overrides needs a default in every row.
    scan_error: null,
    transcript_trust_content: null,
    ...overrides,
  };
}

/** Serves one scanner's results table, and `input` as every result's detail. */
export function mockScanResults(
  network: NetworkFixture,
  scanner: string,
  rows: Record<string, unknown>[],
  input: ScannerInputResponse
): void {
  mockScanners(network, { [scanner]: rows }, input);
}

/** Serves a scan with these scanners' results tables, and `input` as every
 *  result's detail. */
export function mockScanners(
  network: NetworkFixture,
  scanners: Record<string, Record<string, unknown>[]>,
  input: ScannerInputResponse
): void {
  network.use(
    http.get("*/api/v2/scans/:dir/:scanPath", () =>
      HttpResponse.json<Status>(
        createStatus({
          summary: {
            complete: true,
            scanners: Object.fromEntries(
              Object.entries(scanners).map(([scanner, rows]) => [
                scanner,
                {
                  scans: rows.length,
                  results: rows.length,
                  tokens: 0,
                  unscored: 0,
                  errors: rows.filter((row) => row.scan_error != null).length,
                  model_usage: {},
                },
              ])
            ),
          },
        })
      )
    ),
    ...Object.entries(scanners).flatMap(([scanner, rows]) => [
      http.get(`*/api/v2/scans/:dir/:scanPath/${scanner}`, () =>
        HttpResponse.arrayBuffer(
          Uint8Array.from(from(rows).toArrowIPC()).buffer
        )
      ),
      http.get(`*/api/v2/scans/:dir/:scanPath/${scanner}/:uuid`, () =>
        HttpResponse.json<ScannerInputResponse>(input)
      ),
    ])
  );
}
