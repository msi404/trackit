import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import Button from "@atlaskit/button/default/button";
import EmptyState from "@atlaskit/empty-state";
import { Pressable } from "@atlaskit/primitives/compiled";
import Textfield from "@atlaskit/textfield";
import Tooltip from "@atlaskit/tooltip";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FilterIcon,
  InfoIcon,
  SearchIcon,
  SortIcon,
} from "@/lib/icons";
import { reason as reasons, type Reason, type Ticket } from "@/types/workspace";
import { useDashboard } from "./context";
import { PageControls, PagedList, usePage } from "./Pagination";
import { Duration } from "./Duration";
import { PendingEvidence } from "./Discussion";
import { DisplayMenu } from "./DisplayMenu";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { pendingActivity, type PendingActivity } from "./activity";
import { reasonColors } from "./format";

const sortOptions = [
  { value: "latest", label: "Latest first" },
  { value: "longest", label: "Longest first" },
] as const;
type Order = (typeof sortOptions)[number]["value"];
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const visitCount = (n: number) => n + (n === 1 ? " visit" : " visits");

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
        !(ticket.key + " " + ticket.title).toLowerCase().includes(query)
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

type VisitRow = ReturnType<typeof matchTickets>[number]["visits"][number];

export default function PendingReview() {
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
  return (
    <section className="panel related-list flex min-h-64 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2.5">
        <div className="min-w-40 max-w-72 grow basis-48">
          <Textfield
            type="search"
            aria-label="Search Pending tickets"
            placeholder="Search key or title"
            elemBeforeInput={
              <span className="ml-2">
                <SearchIcon label="" size="small" />
              </span>
            }
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value);
              resetPage();
            }}
          />
        </div>
        <DisplayMenu<Reason | "">
          label="Filter by Pending reason"
          icon={FilterIcon}
          value={reason ?? ""}
          options={[
            {
              value: "",
              label: "All reasons",
              description: visitCount(report.pendingCount),
            },
            ...reasons.options.map((value) => ({
              value,
              label: value,
              description: visitCount(counts.get(value) ?? 0),
            })),
          ]}
          onChange={chooseReason}
        />
        {reason && (
          <Link
            className="report-link"
            to="/pending"
            search={{}}
            onClick={resetPage}
          >
            Show all reasons
          </Link>
        )}
        <Button
          appearance="subtle"
          isSelected={ongoing}
          aria-pressed={ongoing}
          onClick={() => {
            setOngoing(!ongoing);
            resetPage();
          }}
        >
          Ongoing only
        </Button>
        <div className="ml-auto">
          <DisplayMenu<Order>
            label="Sort Pending visits"
            icon={SortIcon}
            value={order}
            options={[...sortOptions]}
            onChange={(value) => {
              setOrder(value);
              resetPage();
            }}
          />
        </div>
      </div>
      <div
        key={[
          page.offset,
          page.controls.page.pageSize,
          query,
          reason,
          ongoing,
          order,
        ].join("/")}
        role="region"
        aria-label="Pending review tickets"
        tabIndex={0}
        className="min-h-0 grow overflow-y-auto overscroll-contain border-t focus-visible:-outline-offset-2"
      >
        <div className="pending-grid pending-head">
          <span>Ticket</span>
          <span className="inline-flex items-center gap-1">
            Suggested reason
            <Tooltip
              content="Based on the visible discussion for each visit. Suggestions do not assign responsibility or affect KPI scores."
              tag="span"
            >
              <span className="inline-flex" tabIndex={0}>
                <InfoIcon label="How suggestions work" size="small" />
              </span>
            </Tooltip>
          </span>
          <span>In Pending</span>
          <span>Evidence</span>
        </div>
        {!rows.length && (
          <EmptyState
            header={
              filtered
                ? "No matching tickets in this scope."
                : "No Pending visits in this scope."
            }
            primaryAction={
              filtered ? (
                <Button
                  onClick={() => {
                    setSearch("");
                    setOngoing(false);
                    chooseReason("");
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        {page.items.map(({ ticket, visits }) => (
          <TicketVisits
            key={ticket.key}
            ticket={ticket}
            visits={visits}
            expandedId={expandedId}
            toggle={toggle}
          />
        ))}
      </div>
      {!!rows.length && (
        <div className="shrink-0 border-t px-4 pb-2">
          <PageControls
            {...page.controls}
            onChange={(next) => {
              setExpandedId(undefined);
              page.controls.onChange(next);
            }}
            noun="ticket"
            alwaysShow
            label="Pending review"
          />
        </div>
      )}
    </section>
  );
}

function TicketVisits({
  ticket,
  visits,
  expandedId,
  toggle,
}: {
  ticket: Ticket;
  visits: VisitRow[];
  expandedId?: string;
  toggle: (id: string) => void;
}) {
  const hasOpenVisit = visits.some(({ id }) => id === expandedId);
  const activity = useMemo(
    () => (hasOpenVisit ? pendingActivity(ticket) : undefined),
    [ticket, hasOpenVisit],
  );
  return (
    <article aria-label={"Pending history for " + ticket.key}>
      <PagedList
        label={"Pending visits for " + ticket.key}
        noun="visit"
        items={visits}
      >
        {(visible) =>
          visible.map((row) => (
            <Visit
              key={row.id}
              ticket={ticket}
              row={row}
              activity={expandedId === row.id ? activity : undefined}
              toggle={() => toggle(row.id)}
            />
          ))
        }
      </PagedList>
    </article>
  );
}

function Visit({
  ticket,
  row,
  activity,
  toggle,
}: {
  ticket: Ticket;
  row: VisitRow;
  activity?: PendingActivity;
  toggle: () => void;
}) {
  const { open, activityDate, missingComments } = useDashboard();
  const details = useId();
  const { visit, index, reason } = row;
  const previous = ticket.visits[index - 1]?.status;
  const expanded = !!activity;
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Closing a long discussion above this visit can move it out of view.
    if (expanded) container.current?.scrollIntoView?.({ block: "nearest" });
  }, [expanded]);
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  const unavailable = missingComments.includes(ticket.key);
  return (
    <div className="pending-visit scroll-mt-9" ref={container}>
      <div className="pending-grid pending-row" data-expanded={expanded}>
        <Pressable
          data-link="ticket"
          aria-label={"View " + ticket.key + " history"}
          onClick={() => open(ticket)}
        >
          <IssueTypeIcon item={ticket} />
          {ticket.key}
        </Pressable>
        <Pressable
          data-pending-summary=""
          aria-expanded={expanded}
          aria-controls={expanded ? details : undefined}
          aria-describedby={details + "-duration " + details + "-evidence"}
          aria-label={
            ticket.key +
            " · " +
            ticket.title +
            " · " +
            reason +
            " · " +
            activityDate(visit.at)
          }
          onClick={toggle}
        >
          <span className="min-w-0">
            <span className="block truncate font-semibold" title={ticket.title}>
              {ticket.title}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              <time dateTime={visit.at} title={activityDate(visit.at)}>
                {shortDate.format(new Date(visit.at))}
              </time>
              {previous && " · From " + previous}
            </span>
          </span>
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className="chart-key"
              style={{ background: reasonColors[reason] }}
            />
            <span>
              <span className="block font-medium">{reason}</span>
              {visit.area && visit.area !== reason && (
                <span className="block text-xs text-muted-foreground">
                  Area · {visit.area}
                </span>
              )}
            </span>
          </span>
          <span id={details + "-duration"}>
            <Duration ms={visit.elapsedMs} />
            {visit.ongoing && (
              <span className="block text-xs text-link">Ongoing</span>
            )}
          </span>
          <span id={details + "-evidence"} className="text-[13px]">
            {unavailable ? (
              "Unavailable"
            ) : !visit.reviewedCount ? (
              "No comments"
            ) : (
              <>
                <span>{visit.sources.length} cited</span>
                <span className="block text-xs text-muted-foreground">
                  {visit.reviewedCount} reviewed
                </span>
              </>
            )}
          </span>
          <Chevron label="" />
        </Pressable>
      </div>
      {activity && (
        <div id={details}>
          <PendingEvidence activity={activity} index={index} ticket={ticket} />
        </div>
      )}
    </div>
  );
}
