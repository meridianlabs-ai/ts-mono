import { FC } from "react";

import { useStatus } from "../server/useStatus";

import { StatusCard } from "./StatusCard";

export const StatusSection: FC = () => {
  const { data, error } = useStatus();
  return <StatusCard status={data} error={error} />;
};
