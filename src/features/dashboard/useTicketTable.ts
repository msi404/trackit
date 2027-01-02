import {
  type ColumnDef,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { useEffect, useMemo, useState } from "react";
import type { Ticket } from "@/types/workspace";
import { currentVisit } from "./activity";
import { type ChartFilters, matchesCharts } from "./chart";
import { useDashboard } from "./context";
import { type TicketFilter, ticketFilterPredicate } from "./useTicketFilters";

export const useTicketTable = (
  tickets: Ticket[],
  filters: ChartFilters,
  onChange: ((filters: ChartFilters) => void) | undefined,
  columns: ColumnDef<Ticket>[],
  unavailable: Set<string>,
) => {
  const { status, filter: setStatus } = useDashboard();
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<TicketFilter[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const statuses = useMemo(
    () => [...new Set(tickets.map((t) => currentVisit(t).status))].sort(),
    [tickets],
  );
  const data = useMemo(() => {
    const matches = ticketFilterPredicate(selected, unavailable);
    const search = term.trim().toLowerCase();
    return tickets.filter(
      (ticket) =>
        matchesCharts(ticket, filters) &&
        (!status || currentVisit(ticket).status === status) &&
        matches(ticket) &&
        `${ticket.key} ${ticket.title}`.toLowerCase().includes(search),
    );
  }, [tickets, term, status, filters, selected, unavailable]);

  const table = useReactTable({
    columns,
    data,
    getRowId: (row) => row.key,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    state: { sorting },
    onSortingChange: setSorting,
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
    initialState: { pagination: { pageSize: 10, pageIndex: 0 } },
    enableMultiSort: false,
  });
  // A background refresh can shrink the result set. Keep the current page
  // where possible, resetting only for user changes to filters or sorting.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Each filter or sort change resets pagination on the stable table instance.
  useEffect(() => {
    table.setPageIndex(0);
  }, [table, term, status, filters.status, filters.reason, selected, sorting]);
  const lastPage = Math.max(0, table.getPageCount() - 1);
  useEffect(() => {
    if (table.getState().pagination.pageIndex > lastPage)
      table.setPageIndex(lastPage);
  }, [table, lastPage]);
  const activeSort = sorting[0];

  function clear() {
    setTerm("");
    setStatus("");
    setSelected([]);
    onChange?.({});
  }
  return {
    term,
    setTerm,
    selected,
    setSelected,
    status,
    setStatus,
    statuses,
    data,
    table,
    activeSort,
    clear,
  };
};
