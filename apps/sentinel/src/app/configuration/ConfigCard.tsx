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
  /** The title's heading, where the card sits under a heading of the page's. */
  heading?: "h2" | "h3";
  /** Styles the region and the card in it, where a page sizes them. */
  className?: string;
  cardClassName?: string;
  /** Sits under the header and, with `headClassName`, is styled with it: a page can keep both in view as it scrolls. */
  underHeader?: ReactNode;
  headClassName?: string;
  children: ReactNode;
}

/** A card with a header: a region named by its title. */
export const ConfigCard: FC<ConfigCardProps> = ({
  title,
  hint,
  control,
  busy,
  heading: Heading = "h2",
  className,
  cardClassName,
  underHeader,
  headClassName,
  children,
}) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} aria-busy={busy} className={className}>
      <Card className={cardClassName}>
        <div className={headClassName}>
          <div className={styles.header}>
            <Heading id={titleId} className={styles.title} title={hint}>
              {title}
            </Heading>
            {control && <div className={styles.control}>{control}</div>}
          </div>
          {underHeader}
        </div>
        {children}
      </Card>
    </section>
  );
};
