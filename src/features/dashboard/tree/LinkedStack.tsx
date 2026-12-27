import { useLayoutEffect, useState } from "react";
import { Handle, Position, useUpdateNodeInternals } from "@xyflow/react";
import IconButton from "@atlaskit/button/icon/button";
import { Pressable } from "@atlaskit/primitives/compiled";
import {
  AddIcon,
  ArrowLeftIcon,
  DragIcon,
  InfoIcon,
  MinusIcon,
} from "@/lib/icons";
import { StatusBadge } from "../Status";
import { linkSize, type LinkPanel, type LinkRow } from "./layout";

function TicketRow({ row, index }: { row: LinkRow; index: number }) {
  const { item, backTo, expanded } = row;
  const Toggle = backTo ? ArrowLeftIcon : expanded ? MinusIcon : AddIcon;
  const action = backTo
    ? "Back to " + item.key
    : expanded
      ? "Collapse"
      : "Expand";
  return (
    <li data-index={index} style={{ height: linkSize.row }}>
      <Pressable
        id={"tree-" + row.id}
        data-kind="link"
        aria-expanded={backTo ? undefined : expanded}
        title={item.title}
      >
        <span className="flex items-center justify-between gap-2">
          <strong className="shrink-0 text-link">{item.key}</strong>
          {item.status ? (
            <StatusBadge status={item.status} />
          ) : (
            <span className="text-xs">Status unavailable</span>
          )}
        </span>
        <bdi className="block truncate font-medium">{item.title}</bdi>
        <span className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate text-muted-foreground">
            {item.relation} · {item.assignee ?? "Assignee unavailable"}
          </span>
          <span className="flex shrink-0 items-center gap-1 font-medium text-link">
            <Toggle label="" size="small" color="currentColor" />
            {action}
          </span>
        </span>
      </Pressable>
      <span
        data-details
        className="nodrag absolute right-2 top-1/2 -translate-y-1/2"
      >
        <IconButton
          label={"Details for " + item.key}
          icon={InfoIcon}
          appearance="subtle"
        />
      </span>
    </li>
  );
}

export function LinkedStack({ id, data }: { id: string; data: LinkPanel }) {
  const { rows, visibleRows, parentKey } = data;
  const [scroll, setScroll] = useState(0);
  const updateNodeInternals = useUpdateNodeInternals();
  const scrollable = rows.length > visibleRows;
  const first = Math.floor(scroll / linkSize.row) + 1;
  const last = Math.min(
    rows.length,
    Math.ceil(scroll / linkSize.row) + visibleRows,
  );
  useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [id, scroll, visibleRows, rows.length, updateNodeInternals]);

  return (
    <>
      <Handle type="target" position={Position.Left} />
      <div className="tree-stack tree-linked" data-panel={id}>
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 text-[13px]"
          style={{ height: linkSize.header }}
        >
          <strong className="flex min-w-0 items-center gap-2">
            <DragIcon label="" color="currentColor" size="small" />
            <span className="truncate">{parentKey} · Linked work</span>
          </strong>
          <span className="text-muted-foreground tabular-nums">
            {scrollable
              ? `${first}–${last} of ${rows.length}`
              : rows.length === 1
                ? "1 ticket"
                : rows.length + " tickets"}
          </span>
        </div>
        <ol
          aria-label={parentKey + " linked work"}
          className={
            scrollable ? "nowheel overflow-y-auto overscroll-contain" : ""
          }
          onScroll={(event) => setScroll(event.currentTarget.scrollTop)}
        >
          {rows.map((row, index) => (
            <TicketRow key={row.id} row={row} index={index} />
          ))}
        </ol>
      </div>
      {rows.map((row, index) => {
        // Keep a scrolled-out relationship attached at the nearest list edge.
        const center = (index + 0.5) * linkSize.row - scroll;
        const offset = Math.max(
          5,
          Math.min(visibleRows * linkSize.row - 5, center),
        );
        return (
          <Handle
            key={row.id}
            id={row.id}
            type="source"
            position={Position.Right}
            className={row.expanded ? "" : "invisible"}
            style={{ top: 1 + linkSize.header + offset }}
          />
        );
      })}
    </>
  );
}
