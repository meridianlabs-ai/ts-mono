import { isRecord } from "@tsmono/util";

import type { RecordProcessor } from "./record_processors/types";

export interface MetadataItem {
  id: string;
  key: string;
  value: string | number | boolean | null;
  /** Original (untruncated) value backing this row — objects and arrays
   *  keep their full subtree here while `value` holds the display label. */
  rawValue: unknown;
  depth: number;
  hasChildren: boolean;
  childCount?: number;
  isCollapsed: boolean;
}

type IsCollapsedFn = (
  itemId: string,
  hasChildren: boolean,
  depth: number,
  childCount: number | undefined
) => boolean;

export const treeCollapseRule =
  (
    collapsedIds?: Record<string, boolean>,
    defaultExpandLevel = 1
  ): IsCollapsedFn =>
  (itemId, hasChildren, depth, childCount) =>
    collapsedIds?.[itemId] ??
    (hasChildren &&
      (depth >= defaultExpandLevel ||
        (childCount !== undefined && childCount > 5)));

export const treeItemValue = (item: MetadataItem) =>
  item.hasChildren && !item.isCollapsed ? null : item.value;

export const toTreeItems = (
  record: Record<string, unknown>,
  isCollapsed: IsCollapsedFn = treeCollapseRule(),
  recordProcessors: RecordProcessor[] = [],
  currentDepth = 0,
  currentPath: string[] = []
): MetadataItem[] => {
  // Apply any record processors
  if (recordProcessors.length > 0) {
    for (const processor of recordProcessors) {
      record = processor(record);
    }
  }

  const result: MetadataItem[] = [];

  Object.entries(record).forEach(([key, value], index) => {
    const itemSegment = index.toString();
    result.push(
      ...processNodeRecursive(
        key,
        value,
        currentDepth,
        currentPath,
        itemSegment,
        isCollapsed
      )
    );
  });

  return result;
};

const processNodeRecursive = (
  key: string,
  value: unknown,
  depth: number,
  parentPath: string[],
  thisPath: string,
  isCollapsed: IsCollapsedFn
): MetadataItem[] => {
  const items: MetadataItem[] = [];
  const currentItemPath = [...parentPath, thisPath];
  const id = `${depth}.${currentItemPath.join(".")}`;

  if (isPrimitiveOrNull(value)) {
    items.push({
      id,
      key,
      value: value === undefined ? null : value,
      rawValue: value,
      depth,
      hasChildren: false,
      isCollapsed: false,
    });
    return items;
  }

  // For non-primitives (objects, arrays, functions, etc.)
  let displayValue: string | number | boolean | null;
  let processChildren: boolean;
  let childCount: number | undefined;

  if (Array.isArray(value)) {
    processChildren = true;
    childCount = value.length;
    displayValue = `Array(${value.length})`;
  } else if (typeof value === "object") {
    processChildren = true;
    childCount = Object.keys(value).length;
    displayValue = `Object(${Object.keys(value).length})`;
  } else if (
    typeof value === "function" ||
    typeof value === "symbol" ||
    typeof value === "bigint"
  ) {
    // Other types with a meaningful toString. Treated as leaf nodes.
    displayValue = value.toString();
    processChildren = false;
  } else {
    displayValue = null;
    processChildren = false;
  }

  const collapsed = processChildren
    ? isCollapsed(id, true, depth, childCount)
    : false;

  // Add the item
  items.push({
    id,
    key,
    value: displayValue,
    rawValue: value,
    depth,
    hasChildren: processChildren,
    childCount,
    isCollapsed: collapsed,
  });

  // Process children
  if (processChildren && !collapsed) {
    const childDepth = depth + 1;
    if (Array.isArray(value)) {
      if (value.length > 0) {
        value.forEach((element, index) => {
          const elementKey = `[${index}]`;
          const elementIdentifier = `[${index}]`;
          items.push(
            ...processNodeRecursive(
              elementKey,
              element,
              childDepth,
              currentItemPath,
              elementIdentifier,
              isCollapsed
            )
          );
        });
      }
    } else if (isRecord(value)) {
      // Process object properties
      Object.entries(value).forEach(([childKey, childValue], index) => {
        const childIdentifier = index.toString();
        items.push(
          ...processNodeRecursive(
            childKey,
            childValue,
            childDepth,
            currentItemPath,
            childIdentifier,
            isCollapsed
          )
        );
      });
    }
  }

  return items;
};

const isPrimitiveOrNull = (
  value: unknown
): value is string | number | boolean | null | undefined => {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
};
