import clsx from "clsx";
import { FC } from "react";

import { SegmentedControl } from "@tsmono/react/components";

import styles from "./Choice.module.css";

const SIZE = {
  large: styles.large,
  medium: styles.medium,
  small: styles.small,
};

interface ChoiceProps {
  /** Names the group of buttons. */
  label: string;
  options: { id: string; label: string }[];
  selected: string;
  onChange: (id: string) => void;
  /** 28px beside the Calls card's legend, 26px in a card header, 24px in
   * the footer, as the design has them. */
  size: keyof typeof SIZE;
}

/** One of a few options, as a row of buttons. */
export const Choice: FC<ChoiceProps> = ({
  label,
  options,
  selected,
  onChange,
  size,
}) => (
  <div
    role="group"
    aria-label={label}
    className={clsx(styles.choice, SIZE[size])}
  >
    <SegmentedControl
      segments={options}
      selectedId={selected}
      onSegmentChange={onChange}
    />
  </div>
);
