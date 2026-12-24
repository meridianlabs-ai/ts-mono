import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { FC } from "react";

import { useApi } from "../../state/api";
import { configurationOptions } from "../server/queries";

import styles from "./Details.module.css";
import { EndpointsCard } from "./EndpointsCard";
import { ModelRolesCard } from "./ModelRolesCard";
import { ProcessCard } from "./ProcessCard";
import { SentinelCard } from "./SentinelCard";
import { TasksCard } from "./TasksCard";

/**
 * The right column. It reads the Settings card's query and draws nothing until
 * that has data, so loading and errors are shown once, in the Settings card.
 */
export const DetailsColumn: FC<{ className?: string }> = ({ className }) => {
  const { data } = useQuery(configurationOptions(useApi()));
  if (!data) return null;
  return (
    <div className={clsx(styles.details, className)}>
      <ProcessCard process={data.process} />
      <SentinelCard nodes={data.sentinel} />
      <ModelRolesCard
        roles={data.model_roles}
        generateConfig={data.generate_config}
      />
      <TasksCard tasks={data.tasks} loaded={data.tasks_loaded} />
      {data.endpoints.length > 0 && (
        <EndpointsCard endpoints={data.endpoints} />
      )}
    </div>
  );
};
