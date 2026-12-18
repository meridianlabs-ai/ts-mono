import clsx from "clsx";
import {
  FC,
  KeyboardEvent,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
} from "react";

import { CopyButton, ExpandablePanel } from "@tsmono/react/components";
import { useCollapsibleIds } from "@tsmono/react/hooks";
import { Icon } from "@tsmono/react/icons";
import { VirtualList } from "@tsmono/react/virtual";

import { copyValueText } from "./copyText";
import { resolveStoreKeys } from "./record_processors/store";
import styles from "./RecordTree.module.css";
import {
  toTreeItems,
  treeCollapseRule,
  treeItemValue,
  type MetadataItem,
} from "./recordTreeItems";
import { RenderedContent } from "./RenderedContent";

const kRecordTreeKey = "record-tree-key";

/** VirtualList persistence-key prefix for record trees. Exported so the app's
 *  per-sample reset can clear the persisted snapshots by this prefix. */
export const kMetadataGridKeyPrefix = "metadata-grid-";

interface RecordTreeProps {
  id: string;
  record: Record<string, unknown>;
  className?: string | string[];
  scrollRef?: RefObject<HTMLDivElement | null>;
  defaultExpandLevel?: number;
  processStore?: boolean;
  useBorders?: boolean;
  copyButton?: boolean;
}

/**
 * Renders the MetaDataView component.
 */
export const RecordTree: FC<RecordTreeProps> = ({
  id,
  record,
  className,
  scrollRef,
  defaultExpandLevel,
  processStore = false,
  useBorders = true,
  copyButton = false,
}) => {
  // Only explicit choices persist. Find uses the same defaults as a newly mounted tree.
  const [collapsedIds, setCollapsed, clearIds] = useCollapsibleIds(id);

  // Clear the collapsed ids when the component unmounts
  // eslint-disable-next-line tsmono/no-raw-use-effect -- baselined at rule introduction; migrate to a named hook or derived state
  useEffect(() => {
    return () => {
      clearIds();
    };
  }, [clearIds, id]);

  const items = useMemo(() => {
    return toTreeItems(
      record,
      treeCollapseRule(collapsedIds, defaultExpandLevel),
      processStore ? [resolveStoreKeys] : []
    );
  }, [record, collapsedIds, defaultExpandLevel, processStore]);

  // Keyboard handling for tree
  const keyUpHandler = useCallback(
    (item: MetadataItem, index: number) => {
      return (event: KeyboardEvent) => {
        switch (event.key) {
          case "Enter":
            event.preventDefault();
            event.stopPropagation();
            setCollapsed(item.id, !item.isCollapsed);
            break;
          case "ArrowDown": {
            event.preventDefault();
            event.stopPropagation();
            // focus next
            if (index === items.length - 1) {
              return;
            }
            const treeRoot = document.getElementById(id);
            const nextEl = treeRoot?.querySelector(
              `.${kRecordTreeKey}[data-index="${index + 1}"]`
            );
            if (nextEl instanceof HTMLElement) {
              nextEl.focus();
            }
            break;
          }
          case "ArrowUp": {
            event.preventDefault();
            event.stopPropagation();
            // focus previous
            if (index === 0) {
              return;
            }
            const treeRoot = document.getElementById(id);
            const prevEl = treeRoot?.querySelector(
              `.${kRecordTreeKey}[data-index="${index - 1}"]`
            );
            if (prevEl instanceof HTMLElement) {
              prevEl.focus();
            }
            break;
          }
          case "ArrowRight":
            event.preventDefault();
            event.stopPropagation();
            setCollapsed(item.id, false);
            break;
          case "ArrowLeft":
            event.preventDefault();
            event.stopPropagation();
            setCollapsed(item.id, true);
            break;
        }
      };
    },
    [setCollapsed, items, id]
  );

  const renderRow = (index: number) => {
    const item = items[index];
    if (!item) {
      return null;
    }

    const showValue = treeItemValue(item) !== null;

    return (
      <div
        key={item.id}
        className={clsx(
          styles.keyPairContainer,
          copyButton && styles.keyPairCopy,
          index < items.length - 1 && useBorders
            ? styles.keyPairBordered
            : undefined,
          "text-size-small"
        )}
        style={{
          paddingLeft: `${item.depth * 20}px`,
        }}
      >
        <div
          data-index={index}
          className={clsx(
            kRecordTreeKey,
            styles.key,
            "font-monospace",
            "text-style-secondary"
          )}
          onKeyUp={keyUpHandler(item, index)}
          tabIndex={0}
          role="button"
          onClick={() => {
            setCollapsed(item.id, !item.isCollapsed);
          }}
        >
          <div>
            {item.hasChildren ? (
              <pre className={clsx(styles.pre)}>
                <Icon
                  name={item.isCollapsed ? "treeClosed" : "treeOpen"}
                  className={styles.treeIcon}
                />
              </pre>
            ) : undefined}
          </div>
          <pre className={clsx(styles.pre)}>{item.key}:</pre>
        </div>
        <div>
          {showValue ? (
            <ExpandablePanel
              id={`${id}-collapse-${item.id}`}
              collapse={true}
              lines={15}
              togglePosition="block-left"
            >
              <RenderedContent
                id={`${id}-value-${item.id}`}
                entry={{
                  name: item.key,
                  value: item.value,
                }}
                renderOptions={{ renderString: "pre" }}
              />
            </ExpandablePanel>
          ) : undefined}
        </div>
        {copyButton && showValue ? (
          <div className={styles.copyCell}>
            <CopyButton
              value={copyValueText(item.rawValue)}
              ariaLabel={`Copy ${item.key}`}
            />
          </div>
        ) : undefined}
      </div>
    );
  };

  if (!scrollRef) {
    // No virtualization - render directly
    return (
      // No tabIndex: neither branch is the scroll container (the host's
      // scroller is), and every row is already its own tab stop.
      <div
        id={id}
        className={clsx(className, "samples-list")}
        style={{ width: "100%" }}
      >
        {items.map((_, index) => renderRow(index))}
      </div>
    );
  }
  return (
    <VirtualList<MetadataItem>
      persistenceKey={`${kMetadataGridKeyPrefix}${id}`}
      id={id}
      scrollRef={scrollRef}
      data={items}
      renderRow={renderRow}
      estimatedItemHeight={50}
      overscan={10}
      embedded={true}
      itemSearchText={null}
      className={clsx(className, "samples-list")}
    />
  );
};
