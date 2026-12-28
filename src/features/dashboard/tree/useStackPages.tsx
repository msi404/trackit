import { useRef, useState } from "react";
import IconButton from "@atlaskit/button/icon/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";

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
  const controls = count > size && (
    <nav
      className="nodrag flex shrink-0 items-center gap-1 text-xs tabular-nums"
      aria-label={label + " pages"}
    >
      <IconButton
        icon={ChevronLeftIcon}
        label="Previous Page"
        spacing="compact"
        appearance="subtle"
        isDisabled={index === 0}
        onClick={() => go(index - 1)}
      />
      <span aria-live="polite">
        {index + 1} / {last + 1}
      </span>
      <IconButton
        icon={ChevronRightIcon}
        label="Next Page"
        spacing="compact"
        appearance="subtle"
        isDisabled={index === last}
        onClick={() => go(index + 1)}
      />
    </nav>
  );
  return {
    list,
    scroll,
    controls,
    onScroll: () => setScroll(list.current?.scrollTop ?? 0),
  };
}
