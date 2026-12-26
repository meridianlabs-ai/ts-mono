import clsx from "clsx";
import { FC, Fragment, useId, useState } from "react";

import { Icon } from "@tsmono/react/icons";

import type { GenerateSettingInfo, ModelRoleInfo } from "../../types/api-types";
import { plural } from "../overview/calls";

import { ConfigCard } from "./ConfigCard";
import { generateValue } from "./details";
import styles from "./Details.module.css";
import { Key, Row, Rows, Value } from "./Rows";

interface ModelRolesCardProps {
  roles: ModelRoleInfo[] | null;
  generateConfig: GenerateSettingInfo[] | null;
}

/**
 * The judge model roles, one to a row, over the generate settings every role
 * starts from. A role that sets some of its own has a row that opens in
 * place to show them.
 */
export const ModelRolesCard: FC<ModelRolesCardProps> = ({
  roles,
  generateConfig,
}) => (
  <ConfigCard
    title="Model roles"
    control={
      roles !== null &&
      roles.length > 0 && (
        <span className={styles.count}>{plural(roles.length, "role")}</span>
      )
    }
  >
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
      <col className={styles.nameColumn} />
      <col />
      <col className={styles.wideFigureColumn} />
    </colgroup>
    <thead>
      <tr>
        <th scope="col" className={styles.afterChevron}>
          Role
        </th>
        <th scope="col">Model</th>
        <th scope="col">Own settings</th>
      </tr>
    </thead>
    <tbody>
      {roles.map((role) =>
        role.settings !== null && role.settings.length > 0 ? (
          <RoleWithSettings
            key={role.role}
            role={role}
            settings={role.settings}
          />
        ) : (
          <tr key={role.role}>
            <th scope="row">
              <span className={clsx(styles.mono, styles.unopened)}>
                {role.role}
              </span>
            </th>
            <td className={styles.mono}>{role.model}</td>
            <td className={clsx(styles.mono, styles.secondary)}>none</td>
          </tr>
        )
      )}
    </tbody>
  </table>
);

interface RoleWithSettingsProps {
  role: ModelRoleInfo;
  settings: GenerateSettingInfo[];
}

const RoleWithSettings: FC<RoleWithSettingsProps> = ({ role, settings }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <Fragment>
      <tr
        className={clsx(styles.opens, open && styles.open)}
        onClick={() => setOpen(!open)}
      >
        <th scope="row">
          <button
            type="button"
            className={styles.opener}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            // The row's own click opens it; the button is for the keyboard.
            onClick={(event) => {
              event.stopPropagation();
              setOpen(!open);
            }}
          >
            <Icon
              name={open ? "chevronDown" : "chevronRight"}
              className={styles.chevron}
            />
            <span className={styles.mono}>{role.role}</span>
          </button>
        </th>
        <td className={styles.mono}>{role.model}</td>
        <td className={styles.mono}>{settings.length}</td>
      </tr>
      {open && (
        <tr id={id} className={clsx(styles.rest, styles.open)}>
          <td colSpan={3}>
            <SettingRows settings={settings} className={styles.restRows} />
          </td>
        </tr>
      )}
    </Fragment>
  );
};

const SettingRows: FC<{
  settings: GenerateSettingInfo[];
  className?: string;
}> = ({ settings, className }) => (
  <Rows className={className}>
    {settings.map((setting) => (
      <Row key={setting.key} label={<Key name={setting.key} />}>
        <Value shown={generateValue(setting)} mono />
      </Row>
    ))}
  </Rows>
);

const GenerateConfig: FC<{ settings: GenerateSettingInfo[] }> = ({
  settings,
}) => (
  <>
    <h3 className={styles.group}>Default generate settings</h3>
    {settings.length === 0 ? (
      <p className={styles.message}>none</p>
    ) : (
      <>
        <p className={styles.groupNote}>
          A role&apos;s own settings replace these.
        </p>
        <SettingRows settings={settings} />
      </>
    )}
  </>
);
