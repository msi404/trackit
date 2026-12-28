import {
  ChevronRightIcon,
  CommentIcon,
  SearchIcon,
  ProjectStatusIcon,
  LinkIcon,
  CloseIcon,
} from "@/lib/icons";
import { useEffect, useMemo, useState } from "react";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import { PageControls } from "./Pagination";
import Badge from "@atlaskit/badge";
import Button from "@atlaskit/button/default/button";
import IconButton from "@atlaskit/button/icon/button";
import Textfield from "@atlaskit/textfield";
import Heading from "@atlaskit/heading";
import Tooltip from "@atlaskit/tooltip";
import EmptyState from "@atlaskit/empty-state";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { DisplayMenu } from "./DisplayMenu";
import {
  TicketFilters,
  ticketFilterPredicate,
  type TicketFilter,
} from "./TicketFilters";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { useDashboard } from "./context";
import type { Ticket } from "@/types/workspace";
import { Duration } from "./Duration";
import { StatusBadge, StatusBar } from "./Status";
import { matchesCharts, type ChartFilters } from "./chart";
import { currentVisit } from "./activity";

function LinkedWorkButton({ ticket }: { ticket: Ticket }) {
  const { open } = useDashboard();
  const label = `Linked work items for ${ticket.key} (${ticket.links.length})`;
  return (
    <Tooltip content={label}>
      <IconButton
        appearance="subtle"
        spacing="compact"
        icon={LinkIcon}
        label={label}
        onClick={(event) => {
          event.stopPropagation();
          open(ticket, "links");
        }}
      />
    </Tooltip>
  );
}

const ticketColumns: ColumnDef<Ticket>[] = [
  {
    id: "ticket",
    header: "Ticket",
    accessorKey: "key",
    cell: ({ row }) => (
      <div className="ticket-name flex items-center gap-3">
        <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-link">
          <IssueTypeIcon item={row.original} />
          <span>{row.original.key}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2 py-1">
          <Tooltip tag="span" content={row.original.title}>
            <bdi className="line-clamp-2 break-words whitespace-normal">
              {row.original.title}
            </bdi>
          </Tooltip>
          {!!row.original.links.length && (
            <LinkedWorkButton ticket={row.original} />
          )}
        </span>
      </div>
    ),
  },
  {
    id: "status",
    header: "Status",
    accessorFn: (ticket) => currentVisit(ticket).status,
    cell: ({ row }) => (
      <StatusBadge status={currentVisit(row.original).status} />
    ),
  },
  {
    id: "elapsed",
    header: "Time in status",
    accessorFn: (ticket) => currentVisit(ticket).elapsedMs,
    cell: ({ row }) =>
      currentVisit(row.original).ongoing ? (
        <Duration ms={currentVisit(row.original).elapsedMs} />
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "breakdown",
    header: "Breakdown",
    enableSorting: false,
    cell: ({ row }) => <StatusBar totals={row.original.totals} />,
  },
  {
    header: "Total time",
    accessorKey: "totalMs",
    cell: ({ row }) => (
      <span className="font-medium">
        <Duration ms={row.original.totalMs} />
      </span>
    ),
  },
];

export function TicketTable({
  tickets,
  filters,
  onChange,
}: {
  tickets: Ticket[];
  filters: ChartFilters;
  onChange: (filters: ChartFilters) => void;
}) {
  const { open, missingComments, status, filter: setStatus } = useDashboard();
  const unavailable = useMemo(
    () => new Set(missingComments),
    [missingComments],
  );
  const columns = useMemo<ColumnDef<Ticket>[]>(() => {
    return [
      ...ticketColumns,
      {
        id: "comments",
        header: () => (
          <>
            <span className="comment-column-label">Comments</span>
            <span className="comment-column-icon" aria-hidden>
              <CommentIcon label="" />
            </span>
          </>
        ),
        accessorFn: (ticket) =>
          unavailable.has(ticket.key) ? undefined : ticket.comments.length,
        sortingFn: "basic",
        sortDescFirst: true,
        sortUndefined: "last",
        cell: ({ row, getValue }) => {
          const count = getValue<number | undefined>();

          const trigger = (
            <Button
              appearance="subtle"
              spacing="compact"
              aria-label={
                count === undefined
                  ? `Comments unavailable for ${row.id}`
                  : `Open ${count} ${count === 1 ? "comment" : "comments"} for ${row.id}`
              }
              onClick={(event) => {
                event.stopPropagation();
                open(row.original, "comments");
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span className="comment-row-icon">
                  <CommentIcon label="" />
                </span>
                <span className={count ? "text-link" : "text-muted-foreground"}>
                  {count ?? "—"}
                </span>
              </span>
            </Button>
          );
          return count === undefined ? (
            <Tooltip content="Comments unavailable in this snapshot">
              {trigger}
            </Tooltip>
          ) : (
            trigger
          );
        },
      },
    ];
  }, [unavailable, open]);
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
        (ticket.key + " " + ticket.title).toLowerCase().includes(search),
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
  useEffect(() => {
    table.setPageIndex(0);
  }, [table, term, status, filters.status, filters.reason, selected, sorting]);
  useEffect(() => {
    const lastPage = Math.max(0, table.getPageCount() - 1);
    if (table.getState().pagination.pageIndex > lastPage)
      table.setPageIndex(lastPage);
  }, [table, tickets]);
  const activeSort = sorting[0];
  const head = {
    cells: [
      ...table.getFlatHeaders().map(({ id, column, getContext }) => ({
        key: id,
        content: flexRender(column.columnDef.header, getContext()),
        isSortable: column.getCanSort(),
      })),
      { key: "detail", content: <span className="sr-only">Details</span> },
    ],
  };
  const rows = table.getRowModel().rows.map((row) => ({
    key: row.id,
    onClick: () => open(row.original),
    cells: [
      ...row.getVisibleCells().map((cell) => ({
        key: cell.id,
        content: flexRender(cell.column.columnDef.cell, cell.getContext()),
      })),
      {
        key: "detail",
        content: (
          <IconButton
            appearance="subtle"
            spacing="compact"
            icon={ChevronRightIcon}
            label={"View " + row.id}
          />
        ),
      },
    ],
  }));
  function clear() {
    setTerm("");
    setStatus("");
    setSelected([]);
    onChange({});
  }
  return (
    <section className="panel mt-4">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <div className="mr-auto flex items-center gap-2">
          <Heading size="small" as="h2">
            Tickets
          </Heading>
          <span aria-live="polite" aria-atomic>
            <Badge max={false}>{data.length}</Badge>
            <span className="sr-only"> matching tickets</span>
          </span>
        </div>
        <div className="max-w-60 min-w-36 grow basis-36">
          <Textfield
            type="search"
            aria-label="Search tickets"
            placeholder="Search tickets"
            value={term}
            onChange={(event) => setTerm(event.currentTarget.value)}
            elemBeforeInput={
              <span className="ml-2 flex text-muted-foreground">
                <SearchIcon label="" />
              </span>
            }
          />
        </div>
        <DisplayMenu
          label="Filter by current status"
          value={status}
          icon={ProjectStatusIcon}
          onChange={setStatus}
          options={[
            { value: "", label: "All statuses" },
            ...statuses.map((value) => ({ value, label: value })),
          ]}
        />
        <TicketFilters
          tickets={tickets}
          missing={unavailable}
          selected={selected}
          onChange={setSelected}
        />
      </div>
      {(filters.status || filters.reason || selected.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3 text-xs">
          <span className="text-muted-foreground">Active filters</span>
          {selected.map((item) => (
            <Button
              spacing="compact"
              key={item.field + item.value}
              iconAfter={CloseIcon}
              aria-label={"Remove " + item.field + " filter " + item.value}
              onClick={() =>
                setSelected(selected.filter((other) => other !== item))
              }
            >
              {item.field === "Issue type" && "Type · "}
              {item.value}
            </Button>
          ))}
          {(["status", "reason"] as const).map(
            (field) =>
              filters[field] && (
                <Button
                  spacing="compact"
                  key={field}
                  iconAfter={CloseIcon}
                  aria-label={"Remove " + field + " filter " + filters[field]}
                  onClick={() => onChange({ ...filters, [field]: undefined })}
                >
                  {field === "status" ? "Time in" : "Pending reason ·"}{" "}
                  {filters[field]}
                </Button>
              ),
          )}
          {data.length > 0 && (
            <Button appearance="subtle" spacing="compact" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
      )}
      <div className="ticket-grid">
        {/* External pages keep sorting, including unknown comment counts, in TanStack. */}
        <DynamicTableStateless
          label="Tickets"
          head={head}
          rows={rows}
          isFixedSize
          sortKey={activeSort?.id}
          sortOrder={
            activeSort ? (activeSort.desc ? "DESC" : "ASC") : undefined
          }
          onSort={({ key }: { key: string }) =>
            table.getColumn(key)?.toggleSorting()
          }
          totalRows={data.length}
          emptyView={
            <div role="status">
              <EmptyState
                header="No matching tickets"
                primaryAction={<Button onClick={clear}>Clear filters</Button>}
              />
            </div>
          }
        />
      </div>
      <div className="px-5 pb-3">
        <PageControls
          noun="ticket"
          alwaysShow
          count={data.length}
          page={table.getState().pagination}
          onChange={table.setPagination}
        />
      </div>
    </section>
  );
}
