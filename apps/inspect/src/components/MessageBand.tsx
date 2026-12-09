import { clsx } from "clsx";
import { FC, useCallback } from "react";

import { Icon, logLevelIcon } from "@tsmono/react/icons";

import { useMessageVisibility } from "../state/hooks";

import styles from "./MessageBand.module.css";

interface MessageBandProps {
  id: string;
  message: string;
  type: "info" | "warning" | "error";
  dismissible?: boolean;
  /** Keep the message to one line, ending in an ellipsis. */
  truncate?: boolean;
}

const typeStyles: Record<MessageBandProps["type"], string> = {
  info: styles.info,
  warning: styles.warning,
  error: styles.error,
};

export const MessageBand: FC<MessageBandProps> = ({
  id,
  message,
  type,
  dismissible = true,
  truncate = false,
}) => {
  const [visible, setVisible] = useMessageVisibility(id);
  const handleClick = useCallback(() => {
    setVisible(false);
  }, [setVisible]);

  if (!visible) return null;

  return (
    <div className={clsx(styles.messageBand, typeStyles[type])}>
      <Icon name={logLevelIcon(type) ?? "info"} />
      {truncate ? (
        <span className={styles.truncate} title={message}>
          {message}
        </span>
      ) : (
        message
      )}
      {dismissible ? (
        <button
          type="button"
          className={clsx("btn", styles.messageBandBtn, typeStyles[type])}
          title="Close"
          onClick={handleClick}
        >
          <Icon name="close" />
        </button>
      ) : null}
    </div>
  );
};
