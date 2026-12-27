import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { Pressable } from "@atlaskit/primitives/compiled";
import { DragIcon } from "@/lib/icons";
import { useDashboard } from "../context";
import { Duration } from "../Duration";
import { statusColor } from "../format";
import { StatusBar } from "../Status";
import { timelineSize, type Leaf, type Timeline } from "./layout";

export const VisitSelection = createContext<
  (visit: Extract<Leaf, { kind: "visit" }>) => void
>(() => {});

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function visitId(timeline: string, index: number) {
  return timeline.replace(/timeline$/, "visit-" + index);
}

export function focusRow(row: HTMLElement) {
  const list = row.closest("ol");
  const item = row.closest("li");
  if (item && list)
    list.scrollTop =
      item.offsetTop + (item.offsetHeight - list.clientHeight) / 2;
  row.focus({ preventScroll: true });
}

export function VisitTimeline({
  id,
  data,
}: {
  id: string;
  data: Timeline & { visibleRows: number };
}) {
  const { activityDate } = useDashboard();
  const { ticket } = data;
  const visits = ticket.visits;
  const select = useContext(VisitSelection);
  const list = useRef<HTMLOListElement>(null);
  const scrollable = visits.length > data.visibleRows;
  useLayoutEffect(() => {
    const el = list.current;
    if (el && !el.contains(document.activeElement))
      el.scrollTop = el.scrollHeight;
  }, [visits.length, data.visibleRows]);

  function open(index: number) {
    select({ ...data, kind: "visit", index });
  }

  return (
    <div className="tree-stack tree-timeline" data-panel={id}>
      <div
        className="flex shrink-0 flex-col justify-center gap-2 border-b px-4"
        style={{ height: timelineSize.header }}
      >
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <strong className="flex min-w-0 items-center gap-2">
            <DragIcon label="" color="currentColor" size="small" />
            <span className="truncate">{ticket.key} · Timeline</span>
          </strong>
          <span className="text-muted-foreground">
            <Duration ms={ticket.totalMs} /> total
          </span>
        </div>
        <StatusBar
          totals={visits}
          onVisit={(index) => {
            const row = document.getElementById("tree-" + visitId(id, index));
            if (row) focusRow(row);
            open(index);
          }}
        />
      </div>
      <ol
        ref={list}
        aria-label={ticket.key + " status history"}
        className={
          scrollable ? "nowheel overflow-y-auto overscroll-contain" : ""
        }
      >
        {visits.map((visit, index) => {
          const current = index === visits.length - 1;
          return (
            <li key={index} style={{ height: timelineSize.row }}>
              <Pressable
                id={"tree-" + visitId(id, index)}
                data-kind="visit"
                aria-current={current ? "step" : undefined}
                title={visit.status + " · " + activityDate(visit.at)}
                onClick={(event) => {
                  if (!event.ctrlKey) open(index);
                }}
              >
                <span
                  className="tree-step"
                  style={{ borderColor: statusColor(visit.status) }}
                >
                  {index + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <strong className="truncate">{visit.status}</strong>
                    {current && (
                      <span className="text-xs font-medium text-link">
                        Current
                      </span>
                    )}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    <time dateTime={visit.at}>
                      {shortDate.format(new Date(visit.at))}
                    </time>
                    {visit.reason && (
                      <span className="font-medium"> · {visit.reason}</span>
                    )}
                  </span>
                </span>
                {!visit.completed && (
                  <span className="text-[13px] font-medium tabular-nums">
                    <Duration ms={visit.elapsedMs} />
                  </span>
                )}
              </Pressable>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
