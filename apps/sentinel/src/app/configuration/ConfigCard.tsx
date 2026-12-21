import { FC, ReactNode, useId } from "react";

import { Card } from "@tsmono/react/components";

import styles from "./ConfigCard.module.css";

interface ConfigCardProps {
  title: string;
  /** Sits at the end of the header, wrapping under the title when narrow. */
  control?: ReactNode;
  children: ReactNode;
}

/** A card of the Configuration page: a region named by its title. */
export const ConfigCard: FC<ConfigCardProps> = ({
  title,
  control,
  children,
}) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <Card>
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {control && <div className={styles.control}>{control}</div>}
        </div>
        {children}
      </Card>
    </section>
  );
};
