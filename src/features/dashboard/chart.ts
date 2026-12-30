import { useState } from "react";
import type { Reason, Ticket } from "@/types/workspace";
import { statusColor } from "./format";

export type ChartFilters = { status?: string; reason?: Reason };

export function matchesCharts(
  ticket: Ticket,
  { status, reason }: ChartFilters,
) {
  return (
    (!status ||
      ticket.totals.some(
        (item) => item.status === status && item.elapsedMs > 0,
      )) &&
    (!reason || ticket.visits.some((visit) => visit.reason === reason))
  );
}

const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function share(value: number, total: number) {
  if (!total || !value) return "0%";
  return value / total < 0.001 ? "<0.1%" : percent.format(value / total);
}

// Chart marks and their keyboard-accessible legend share the same preview.
export function useHighlight<T extends string>(
  selected: T | undefined,
  select: (next?: T) => void,
) {
  const [preview, setPreview] = useState<T>();
  const active = preview ?? selected;
  const clear = () => setPreview(undefined);
  const toggle = (value: T) => select(selected === value ? undefined : value);
  const handlers = (value: T) => ({
    onMouseEnter: () => setPreview(value),
    onMouseLeave: clear,
    onFocus: () => setPreview(value),
    onBlur: clear,
    onClick: () => toggle(value),
    "aria-pressed": selected === value,
    "data-highlighted": active === value,
  });
  return { active, handlers, setPreview, clear, toggle };
}

export const statusSeries = (totals: Ticket["totals"]) => {
  const segments = totals
    .map(({ status, elapsedMs }, index) => ({ status, elapsedMs, index }))
    .filter((t) => t.elapsedMs > 0);
  const total = segments.reduce((sum, t) => sum + t.elapsedMs, 0);
  // Series keys are independent of user-supplied Jira names.
  const config = Object.fromEntries(
    segments.map(({ status }, i) => [
      `s${i}`,
      { label: status, color: statusColor(status) },
    ]),
  );
  const data = [
    Object.fromEntries(
      segments.map(({ elapsedMs }, i) => [`s${i}`, elapsedMs]),
    ),
  ];
  return { segments, total, config, data };
};
