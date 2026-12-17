import { Log } from "../client/api/types";

/**
 * Scorer/metric column discovery — the answer to "which score columns do
 * these logs offer", derived from their results.
 */

export interface ScorerMetricInfo {
  scorerName: string;
  metricName: string;
  valueType: string;
}

/** Unique (scorer, metric) pairs discovered across logs, keyed by
 *  `scorerMetricKey`. Drives which score columns the log list offers. */
export type ScorerMap = Record<string, ScorerMetricInfo>;

/**
 * Build a stable, unique column key for a (scorer, metric) pair. The reducer
 * is intentionally omitted so the same logical metric is one column regardless
 * of whether the log recorded `reducer=null` (default, silently mean) or
 * `reducer="mean"` (explicit). "/" is used as separator ("." meant
 * nested-object access to the original AG grid; the format persists in
 * stored views, so it stays).
 */
export const scorerMetricKey = (
  scorerName: string,
  metricName: string
): string => `${scorerName}/${metricName}`;

/**
 * Detect all unique (scorer, reducer, metric) combinations across all logs
 * from their results. Collapsing on metric name alone would merge distinct
 * scorers emitting the same metric (e.g. two "accuracy"s) into one column.
 */
export function computeScorerMap(logs: Log[]): ScorerMap {
  const info: ScorerMap = {};

  for (const log of logs) {
    if (log.header?.results?.scores) {
      for (const evalScore of log.header.results.scores) {
        for (const [metricName, metric] of Object.entries(evalScore.metrics)) {
          const key = scorerMetricKey(evalScore.name, metricName);
          info[key] = {
            scorerName: evalScore.name,
            metricName,
            valueType: typeof metric.value,
          };
        }
      }
    }
  }

  return info;
}

/** Content equality for two scorer maps, independent of key order. */
export function scorerMapsEqual(a: ScorerMap, b: ScorerMap): boolean {
  if (a === b) return true;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  for (const key of aKeys) {
    const av = a[key];
    const bv = b[key];
    if (
      !av ||
      !bv ||
      av.scorerName !== bv.scorerName ||
      av.metricName !== bv.metricName ||
      av.valueType !== bv.valueType
    ) {
      return false;
    }
  }
  return true;
}
