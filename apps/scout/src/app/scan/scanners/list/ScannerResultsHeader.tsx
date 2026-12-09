import clsx from "clsx";
import { FC, MouseEvent, Ref, useCallback } from "react";

import { Icon } from "@tsmono/react/icons";

import { useStore } from "../../../../state/store";

import styles from "./ScannerResultsHeader.module.css";
import { GridDescriptor } from "./ScannerResultsList";

interface ScannerResultsHeaderProps {
  gridDescriptor: GridDescriptor;
  ref?: Ref<HTMLDivElement>;
}
export const ScannerResultsHeader: FC<ScannerResultsHeaderProps> = ({
  gridDescriptor,
  ref,
}) => {
  // Column information
  const hasLabel = gridDescriptor.columns.includes("label");
  const hasError = gridDescriptor.columns.includes("error");
  const hasValidations = gridDescriptor.columns.includes("validations");

  return (
    <div
      ref={ref}
      style={gridDescriptor.gridStyle}
      className={clsx(
        styles.header,
        "text-size-smallest",
        "text-style-label",
        "text-style-secondary"
      )}
    >
      <ColumnHeader label="Result" />
      {hasLabel && <ColumnHeader label="Label" />}
      <ColumnHeader label="Value" />
      {hasValidations && <ColumnHeader label="Validation" />}
      {hasError && <ColumnHeader label="Error" />}
    </div>
  );
};

const ColumnHeader: FC<{
  label: string;
  className?: string | string[];
}> = ({ label, className }) => {
  const sortResults = useStore((state) => state.sortResults);
  const setSortResults = useStore((state) => state.setSortResults);
  const sort = sortResults?.find((s) => s.column === label);

  const handleSort = useCallback(
    (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();

      const nextSortDirection =
        sort?.direction === undefined
          ? "asc"
          : sort.direction === "asc"
            ? "desc"
            : undefined;

      if (!nextSortDirection) {
        // remove sorting for this column
        if (e.shiftKey) {
          // multi-column sort
          const newSorts = sortResults
            ? sortResults.filter((s) => s.column !== label)
            : [];
          setSortResults(newSorts.length > 0 ? newSorts : undefined);
        } else {
          setSortResults(undefined);
        }
        return;
      } else {
        if (e.shiftKey) {
          // multi-column sort
          const newSorts = sortResults ? [...sortResults] : [];
          const existingIndex = newSorts.findIndex((s) => s.column === label);
          if (existingIndex >= 0) {
            newSorts[existingIndex] = {
              column: label,
              direction: nextSortDirection,
            };
          } else {
            newSorts.push({ column: label, direction: nextSortDirection });
          }
          setSortResults(newSorts);
        } else {
          setSortResults([{ column: label, direction: nextSortDirection }]);
        }
      }
    },
    [sort, sortResults, setSortResults, label]
  );

  return (
    <button
      type="button"
      className={clsx(className, styles.clickable)}
      onClick={handleSort}
    >
      {label}
      {sort && (
        <Icon name={sort.direction === "asc" ? "arrowUp" : "arrowDown"} />
      )}
    </button>
  );
};
