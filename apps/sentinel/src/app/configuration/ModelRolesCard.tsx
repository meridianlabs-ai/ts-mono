import { FC } from "react";

import type { GenerateSettingInfo, ModelRoleInfo } from "../../types/api-types";

import { ConfigCard } from "./ConfigCard";
import { generateValue } from "./details";
import styles from "./Details.module.css";
import { Key, Row, Rows, Value } from "./Rows";

interface ModelRolesCardProps {
  roles: ModelRoleInfo[] | null;
  generateConfig: GenerateSettingInfo[] | null;
}

export const ModelRolesCard: FC<ModelRolesCardProps> = ({
  roles,
  generateConfig,
}) => (
  <ConfigCard title="Model roles">
    {roles === null ? (
      <p className={styles.message}>Not available for this host</p>
    ) : (
      <>
        {roles.length === 0 ? (
          <p className={styles.message}>none</p>
        ) : (
          <RolesTable roles={roles} />
        )}
        {generateConfig !== null && (
          <GenerateConfig settings={generateConfig} />
        )}
      </>
    )}
  </ConfigCard>
);

const RolesTable: FC<{ roles: ModelRoleInfo[] }> = ({ roles }) => (
  <table className={styles.table}>
    <colgroup>
      <col className={styles.labelColumn} />
      <col />
    </colgroup>
    <thead>
      <tr>
        <th scope="col">Role</th>
        <th scope="col">Model</th>
      </tr>
    </thead>
    <tbody>
      {roles.map(({ role, model }) => (
        <tr key={role}>
          <th scope="row" className={styles.mono}>
            {role}
          </th>
          <td className={styles.mono}>{model}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

const GenerateConfig: FC<{ settings: GenerateSettingInfo[] }> = ({
  settings,
}) => (
  <>
    <h3 className={styles.group}>Every judge model</h3>
    {settings.length === 0 ? (
      <p className={styles.message}>none</p>
    ) : (
      <Rows>
        {settings.map((setting) => (
          <Row key={setting.key} label={<Key name={setting.key} />}>
            <Value shown={generateValue(setting)} mono />
          </Row>
        ))}
      </Rows>
    )}
  </>
);
