import clsx from "clsx";
import { ChangeEvent, FC, useCallback } from "react";

import { useStore } from "../../../../state/store";
import { ResultGroup, ScanResultSummary } from "../../../types";
import { resultIdentifierStr, resultLog } from "../../../utils/results";

import styles from "./ScannerResultsGroup.module.css";

export const ScannerResultsGroup: FC<{ options: ResultGroup[] }> = ({
  options,
}) => {
  const setGroupResultsBy = useStore((state) => state.setGroupResultsBy);
  const groupResultsBy = useStore((state) => state.groupResultsBy);

  const handleChange = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => {
      setGroupResultsBy(toVal(e.target.value));
    },
    [setGroupResultsBy]
  );

  const groupByOpts = [
    { label: "Source", value: "source" },
    { label: "Label", value: "label" },
    { label: "Id", value: "id" },
    { label: "Epoch", value: "epoch" },
    { label: "Model", value: "model" },
  ].filter((opt) => options.includes(toVal(opt.value)));
  if (groupByOpts.length === 0) {
    return null;
  }
  groupByOpts.unshift({ label: "None", value: "none" });

  return (
    <div className={styles.flex}>
      <span
        className={clsx(
          "sort-filter-label",
          "text-size-smallest",
          "text-style-label",
          "text-style-secondary",
          styles.label
        )}
      >
        Group:
      </span>
      <select
        id={"scan-result-filter"}
        className={clsx("form-select", "form-select-sm", "text-size-smallest")}
        aria-label=".sort-filter-label"
        value={groupResultsBy || "none"}
        onChange={handleChange}
      >
        {groupByOpts.map((option) => {
          return (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          );
        })}
      </select>
    </div>
  );
};

// The groupings worth offering for these results.
export const resultGroupOptions = (
  results: ScanResultSummary[]
): ResultGroup[] => {
  if (results.length === 0) {
    return [];
  }

  const hasLabel = results.some((summary) => summary.label !== undefined);

  const logCount = results.reduce((logs, summary) => {
    const log = resultLog(summary);
    if (log) {
      logs.add(log);
      return logs;
    } else {
      return logs;
    }
  }, new Set<string>()).size;
  const hasManyLogs = logCount > 1;

  const idStrs = results
    .map((summary) => resultIdentifierStr(summary))
    .filter((id): id is string => id !== undefined);
  const hasRepeatedIds = idStrs.length !== new Set(idStrs).size;

  const epochStrs = results
    .map((summary) => summary.transcriptMetadata.epoch)
    .filter((e): e is number => e !== undefined);
  const hasEpochs = new Set(epochStrs).size > 1;

  const models = results
    .map((summary) => summary.transcriptModel)
    .filter((m) => m !== undefined);
  const hasModels = models.length > 1;

  const options: Array<ResultGroup> = [];
  if (hasLabel) {
    options.push("label");
  }
  if (hasManyLogs) {
    options.push("source");
  }
  if (hasRepeatedIds) {
    options.push("id");
  }
  if (hasEpochs) {
    options.push("epoch");
  }
  if (hasModels) {
    options.push("model");
  }
  return options;
};

const toVal = (v: string | null): ResultGroup => {
  if (v === "source") {
    return "source";
  } else if (v === "label") {
    return "label";
  } else if (v === "id") {
    return "id";
  } else if (v === "epoch") {
    return "epoch";
  } else if (v === "model") {
    return "model";
  } else {
    return "none";
  }
};
