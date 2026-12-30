import { useRef, useState } from "react";

// Keep every row mounted for Jump to a node, chart focus and edge anchors.
export function useStackPages(
  label: string,
  count: number,
  size: number,
  rowHeight: number,
) {
  const list = useRef<HTMLOListElement>(null);
  const [scroll, setScroll] = useState(0);
  const height = rowHeight * size;
  const last = Math.ceil(count / size) - 1;
  const maxScroll = Math.max(0, (count - size) * rowHeight);
  const index =
    scroll >= maxScroll - 1 ? last : Math.floor((scroll + 1) / height);
  function go(page: number) {
    if (list.current)
      list.current.scrollTop = Math.min(maxScroll, height * page);
  }
  return {
    list,
    scroll,
    controls: count > size ? { label, index, last, go } : null,
    onScroll: () => setScroll(list.current?.scrollTop ?? 0),
  };
}
