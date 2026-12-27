import { useQuery } from "@tanstack/react-query";
import { FC, useRef, useState } from "react";

import { useEventListener, useScrollTrack } from "@tsmono/react/hooks";

import { useApi } from "../../state/api";
import { configurationOptions } from "../server/queries";

import styles from "./ConfigurationPage.module.css";
import { EndpointsCard } from "./EndpointsCard";
import { ModelRolesCard } from "./ModelRolesCard";
import { ProcessCard } from "./ProcessCard";
import { SentinelCard } from "./SentinelCard";
import { SettingsCard } from "./SettingsCard";

const SENTINEL = "configuration-sentinel";
const MODEL_ROLES = "configuration-model-roles";
const ENDPOINTS = "configuration-endpoints";
const SETTINGS = "configuration-settings";
const PROCESS = "configuration-process";

// The page's sections, in the order they are drawn.
const SECTIONS = [
  { id: SENTINEL, name: "Sentinel" },
  { id: MODEL_ROLES, name: "Model roles" },
  { id: ENDPOINTS, name: "Endpoints" },
  { id: SETTINGS, name: "Settings" },
  { id: PROCESS, name: "Process" },
];

const SECTION_IDS = SECTIONS.map((section) => section.id);
const LAST_SECTION = PROCESS;
const NO_SECTIONS: string[] = [];

/**
 * The server's configuration, one section under another. The list of
 * sections stays above them as they scroll, and marks the one in view. The
 * Settings card says that the configuration is loading or could not be read,
 * and the other cards are drawn once it has arrived.
 */
export const ConfigurationPage: FC = () => {
  const { data } = useQuery(configurationOptions(useApi()));
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [atTop, setAtTop] = useState(SENTINEL);
  const [atEnd, setAtEnd] = useState(false);
  // The section a click chose, and where the page stood once it was shown.
  // It stays the current one until the reader scrolls from there: a section
  // near the end can't reach the top, and is the one asked for all the same.
  const [picked, setPicked] = useState<{ id: string; at: number } | null>(null);

  // Nothing is followed until every section is drawn, so that the one
  // section drawn while the rest load isn't marked for being alone. The
  // section at the top is the current one, wherever the page is scrolled.
  useScrollTrack(data ? SECTION_IDS : NO_SECTIONS, setAtTop, scrollRef, {
    topOffset: 0,
    advanceDetectionPointAtEnd: false,
  });

  // The last section can't reach the top, so it is the current one only
  // when the page is scrolled as far as it goes.
  useEventListener(scrollRef, "scroll", () => {
    const scroller = scrollRef.current;
    if (scroller === null) return;
    const left =
      scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    setAtEnd(scroller.scrollTop > 0 && left <= 1);
    if (picked !== null && scroller.scrollTop !== picked.at) setPicked(null);
  });

  const current = picked?.id ?? (atEnd && data ? LAST_SECTION : atTop);

  const show = (id: string): void => {
    const section = document.getElementById(id);
    if (section !== null && typeof section.scrollIntoView === "function") {
      section.scrollIntoView({ block: "start" });
    }
    setPicked({ id, at: scrollRef.current?.scrollTop ?? 0 });
  };

  return (
    <div className={styles.page}>
      <nav className={styles.sections} aria-label="Configuration sections">
        <ul>
          {SECTIONS.map(({ id, name }) => (
            <li key={id}>
              <button
                type="button"
                className={styles.section}
                aria-current={current === id ? "true" : undefined}
                disabled={!data && id !== SETTINGS}
                onClick={() => show(id)}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div ref={scrollRef} className={styles.scroll}>
        <div className={styles.cards}>
          {data && (
            <>
              <div id={SENTINEL}>
                <SentinelCard nodes={data.sentinel} />
              </div>
              <div id={MODEL_ROLES}>
                <ModelRolesCard
                  roles={data.model_roles}
                  generateConfig={data.generate_config}
                />
              </div>
              <div id={ENDPOINTS}>
                <EndpointsCard endpoints={data.endpoints} />
              </div>
            </>
          )}
          <div id={SETTINGS}>
            <SettingsCard />
          </div>
          {data && (
            <div id={PROCESS}>
              <ProcessCard process={data.process} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
