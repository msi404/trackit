import { useUpdateNodeInternals } from "@xyflow/react";
import { useLayoutEffect } from "react";
import { type LinkPanel, linkSize } from "./layout";
import { useStackPages } from "./useStackPages";

export const useLinkedStack = (id: string, data: LinkPanel) => {
  const { rows, visibleRows, parentKey } = data;
  const { list, scroll, controls, onScroll } = useStackPages(
    `${parentKey} linked work`,
    rows.length,
    visibleRows,
    linkSize.row,
  );
  const updateNodeInternals = useUpdateNodeInternals();
  const scrollable = rows.length > visibleRows;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Scroll and row changes move React Flow handles in the DOM.
  useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [id, scroll, visibleRows, rows.length, updateNodeInternals]);

  return {
    rows,
    visibleRows,
    parentKey,
    list,
    scroll,
    controls,
    onScroll,
    scrollable,
  };
};
