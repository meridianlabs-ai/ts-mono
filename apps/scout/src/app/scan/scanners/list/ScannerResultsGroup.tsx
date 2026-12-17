import clsx from "clsx";
import { FC } from "react";

import styles from "./ScannerResultsGroup.module.css";

interface ScannerResultsGroupProps {
  group: string;
  minWidth?: string;
}

export const ScannerResultsGroup: FC<ScannerResultsGroupProps> = ({
  group,
  minWidth,
}) => {
  return (
    <div className={clsx(styles.row)} style={{ minWidth }}>
      <div className={clsx("text-style-secondary", "text-size-smallest")}>
        {group}
      </div>
    </div>
  );
};
