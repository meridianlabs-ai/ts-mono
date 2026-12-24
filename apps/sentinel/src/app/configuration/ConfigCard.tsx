import { FC, ReactNode, useId } from "react";

import { Card } from "@tsmono/react/components";

import styles from "./ConfigCard.module.css";

interface ConfigCardProps {
  title: string;
  /** A hover tip on the title. */
  hint?: string;
  /** Sits at the end of the header, wrapping under the title when narrow. */
  control?: ReactNode;
  /** Its first data is still loading. */
  busy?: boolean;
  children: ReactNode;
}

/** A card with a header: a region named by its title. */
export const ConfigCard: FC<ConfigCardProps> = ({
  title,
  hint,
  control,
  busy,
  children,
}) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} aria-busy={busy}>
      <Card>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title} title={hint}>
            {title}
          </h2>
          {control && <div className={styles.control}>{control}</div>}
        </div>
        {children}
      </Card>
    </section>
  );
};
