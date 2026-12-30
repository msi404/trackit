import { useNavigate, useSearch } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Reason, Ticket } from "@/types/workspace";
import { pendingActivity } from "./activity";
import { useDashboard } from "./context";
import { usePage } from "./usePage";

export const sortOptions = [
  { value: "latest", label: "Latest first" },
  { value: "longest", label: "Longest first" },
] as const;
export type Order = (typeof sortOptions)[number]["value"];
// Keep repeat visits together. Rank a ticket by its latest or longest matching visit.
function matchTickets(
  tickets: Ticket[],
  query: string,
  reason: Reason | undefined,
  ongoing: boolean,
  order: Order,
) {
  return tickets
    .flatMap((ticket) => {
      if (
        query &&
        !`${ticket.key} ${ticket.title}`.toLowerCase().includes(query)
      )
        return [];
      const visits = ticket.visits
        .flatMap((visit, index) => {
          if (
            !visit.reason ||
            (reason && visit.reason !== reason) ||
            (ongoing && !visit.ongoing)
          )
            return [];
          return [
            {
              id: [ticket.key, visit.at, index].join("/"),
              index,
              visit,
              reason: visit.reason,
              rank: order === "latest" ? Date.parse(visit.at) : visit.elapsedMs,
            },
          ];
        })
        .sort((a, b) => b.rank - a.rank);
      return visits.length ? [{ ticket, visits }] : [];
    })
    .sort((a, b) => b.visits[0].rank - a.visits[0].rank);
}

export type VisitRow = ReturnType<
  typeof matchTickets
>[number]["visits"][number];
export const usePendingReview = () => {
  const { report } = useDashboard();
  const { reason } = useSearch({ from: "/pending" });
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [ongoing, setOngoing] = useState(false);
  const [order, setOrder] = useState<Order>("latest");
  const [expandedId, setExpandedId] = useState<string>();
  const query = search.trim().toLowerCase();
  const rows = useMemo(
    () => matchTickets(report.tickets, query, reason, ongoing, order),
    [report.tickets, query, reason, ongoing, order],
  );
  const page = usePage(rows);
  const counts = new Map(
    report.reasons.map((item) => [item.reason, item.count]),
  );
  const filtered = !!(reason || query || ongoing);
  function resetPage() {
    page.controls.onChange({ ...page.controls.page, pageIndex: 0 });
    setExpandedId(undefined);
  }
  function chooseReason(value: Reason | "") {
    resetPage();
    void navigate({ to: "/pending", search: value ? { reason: value } : {} });
  }
  function toggle(id: string) {
    setExpandedId((previous) => (previous === id ? undefined : id));
  }

  return {
    pendingCount: report.pendingCount,
    query,

    reason,
    search,
    searchFor: (value: string) => {
      setSearch(value);
      resetPage();
    },
    ongoing,
    toggleOngoing: () => {
      setOngoing(!ongoing);
      resetPage();
    },
    clearFilters: () => {
      setSearch("");
      setOngoing(false);
      chooseReason("");
    },
    order,
    chooseOrder: (value: Order) => {
      setOrder(value);
      resetPage();
    },
    expandedId,
    rows,
    page,
    changePage: (next: typeof page.controls.page) => {
      setExpandedId(undefined);
      page.controls.onChange(next);
    },
    counts,
    filtered,
    resetPage,
    chooseReason,
    toggle,
  };
};

export const useExpandedActivity = (
  ticket: Ticket,
  visits: VisitRow[],
  expandedId?: string,
) => {
  const hasOpenVisit = visits.some(({ id }) => id === expandedId);
  const activity = useMemo(
    () => (hasOpenVisit ? pendingActivity(ticket) : undefined),
    [ticket, hasOpenVisit],
  );
  return activity;
};

export const useVisitContainer = (expanded: boolean) => {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Closing a long discussion above this visit can move it out of view.
    if (expanded) container.current?.scrollIntoView?.({ block: "nearest" });
  }, [expanded]);
  return container;
};
