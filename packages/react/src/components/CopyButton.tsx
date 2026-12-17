import clsx from "clsx";
import { FC } from "react";

import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { Icon, IconName } from "../icons";

import styles from "./CopyButton.module.css";

interface CopyButtonProps {
  icon?: IconName;
  title?: string;
  /** A lazy value can decline the copy by returning undefined. */
  value: string | (() => string | undefined);
  className?: string;
  ariaLabel?: string;
}

export const CopyButton: FC<CopyButtonProps> = ({
  icon,
  title,
  value,
  className = "",
  ariaLabel = "Copy to clipboard",
}) => {
  const { copied, copy } = useCopyToClipboard();

  return (
    <button
      type="button"
      className={clsx("copy-button", styles.copyButton, className)}
      onClick={() => {
        const text = typeof value === "function" ? value() : value;
        if (text !== undefined) copy(text);
      }}
      aria-label={ariaLabel}
      disabled={copied}
      title={title}
    >
      <Icon
        name={copied ? "confirm" : (icon ?? "copy")}
        className={copied ? "primary" : undefined}
      />
    </button>
  );
};
