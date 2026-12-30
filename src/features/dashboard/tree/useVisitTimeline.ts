import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { useDashboard } from "../context";
import type { Leaf, Timeline } from "./layout";

export const VisitSelection = createContext<
  (visit: Extract<Leaf, { kind: "visit" }>) => void
>(() => {});
export function visitId(timeline: string, index: number) {
  return timeline.replace(/timeline$/, `visit-${index}`);
}

export function focusRow(row: HTMLElement) {
  const list = row.closest("ol");
  const item = row.closest("li");
  if (item && list)
    list.scrollTop =
      item.offsetTop + (item.offsetHeight - list.clientHeight) / 2;
  row.focus({ preventScroll: true });
}
export const useVisitTimeline = (data: Timeline & { visibleRows: number }) => {
  const { activityDate } = useDashboard();
  const { ticket } = data;
  const visits = ticket.visits;
  const select = useContext(VisitSelection);
  const list = useRef<HTMLOListElement>(null);
  const scrollable = visits.length > data.visibleRows;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reposition the list only when its content or viewport height changes.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && !el.contains(document.activeElement))
      el.scrollTop = el.scrollHeight;
  }, [visits.length, data.visibleRows]);

  function open(index: number) {
    select({ ...data, kind: "visit", index });
  }

  return { activityDate, ticket, visits, list, scrollable, open };
};
