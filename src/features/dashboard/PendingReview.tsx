import Button from "@atlaskit/button/default/button";
import { Pressable } from "@atlaskit/primitives/compiled";
import Textfield from "@atlaskit/textfield";
import Tooltip from "@atlaskit/tooltip";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { EmptyView } from "@/components/EmptyView";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FilterIcon,
  InfoIcon,
  SearchIcon,
  SortIcon,
} from "@/lib/icons";
import { type Reason, reason as reasons, type Ticket } from "@/types/workspace";
import type { PendingActivity } from "./activity";
import { useDashboard } from "./context";
import { VisitEvidence, VisitOutcome } from "./Discussion";
import { DisplayMenu } from "./DisplayMenu";
import { Duration } from "./Duration";
import { reasonColors } from "./format";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { PageControls, PagedList } from "./Pagination";
import {
  type Order,
  sortOptions,
  useExpandedActivity,
  usePendingReview,
  useVisitContainer,
  type VisitRow,
} from "./usePendingReview";

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const visitCount = (n: number) => n + (n === 1 ? " visit" : " visits");

const PendingReview = () => {
  const {
    pendingCount,
    query,
    changePage,
    reason,
    search,
    searchFor,
    ongoing,
    toggleOngoing,
    clearFilters,
    order,
    chooseOrder,
    expandedId,
    rows,
    page,
    counts,
    filtered,
    resetPage,
    chooseReason,
    toggle,
  } = usePendingReview();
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
            onChange={(event) => searchFor(event.currentTarget.value)}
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
              description: visitCount(pendingCount),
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
          onClick={toggleOngoing}
        >
          Ongoing only
        </Button>
        <div className="ml-auto">
          <DisplayMenu<Order>
            label="Sort Pending visits"
            icon={SortIcon}
            value={order}
            options={[...sortOptions]}
            onChange={chooseOrder}
          />
        </div>
      </div>
      <section
        key={[
          page.offset,
          page.controls.page.pageSize,
          query,
          reason,
          ongoing,
          order,
        ].join("/")}
        aria-label="Pending review tickets"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the ticket region.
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
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Focus exposes the tooltip to keyboard users. */}
              <span className="inline-flex" tabIndex={0}>
                <InfoIcon label="How suggestions work" size="small" />
              </span>
            </Tooltip>
          </span>
          <span>In Pending</span>
          <span>Evidence</span>
        </div>
        {!rows.length && (
          <EmptyView
            kind={filtered ? "search" : "comments"}
            header={
              filtered
                ? "No matching tickets in this scope."
                : "No Pending visits in this scope."
            }
            primaryAction={
              filtered ? (
                <Button onClick={clearFilters}>Clear filters</Button>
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
      </section>
      {!!rows.length && (
        <div className="shrink-0 border-t px-4 pb-2">
          <PageControls
            {...page.controls}
            onChange={changePage}
            noun="ticket"
            alwaysShow
            label="Pending review"
          />
        </div>
      )}
    </section>
  );
};

export default PendingReview;

const TicketVisits = ({
  ticket,
  visits,
  expandedId,
  toggle,
}: {
  ticket: Ticket;
  visits: VisitRow[];
  expandedId?: string;
  toggle: (id: string) => void;
}) => {
  const activity = useExpandedActivity(ticket, visits, expandedId);
  return (
    <article aria-label={`Pending history for ${ticket.key}`}>
      <PagedList
        label={`Pending visits for ${ticket.key}`}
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
};

const Visit = ({
  ticket,
  row,
  activity,
  toggle,
}: {
  ticket: Ticket;
  row: VisitRow;
  activity?: PendingActivity;
  toggle: () => void;
}) => {
  const { open, activityDate, missingComments } = useDashboard();
  const details = useId();
  const { visit, index, reason } = row;
  const previous = ticket.visits[index - 1]?.status;
  const expanded = !!activity;
  const container = useVisitContainer(expanded);
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  const unavailable = missingComments.includes(ticket.key);
  return (
    <div className="pending-visit scroll-mt-9" ref={container}>
      <div className="pending-grid pending-row" data-expanded={expanded}>
        <Pressable
          data-link="ticket"
          aria-label={`View ${ticket.key} history`}
          onClick={() => open(ticket)}
        >
          <IssueTypeIcon item={ticket} />
          {ticket.key}
        </Pressable>
        <Pressable
          data-pending-summary=""
          aria-expanded={expanded}
          aria-controls={expanded ? details : undefined}
          aria-describedby={`${details}-outcome ${details}-duration ${details}-evidence`}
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
              {previous && ` · From ${previous}`}
            </span>
          </span>
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className="chart-key"
              style={{ background: reasonColors[reason] }}
            />
            <span className="min-w-0">
              <span className="flex items-center gap-2">
                <span className="font-medium">{reason}</span>
                <span
                  id={`${details}-outcome`}
                  className="flex shrink-0 empty:hidden"
                >
                  <VisitOutcome visit={visit} />
                </span>
              </span>
              {visit.area && visit.area !== reason && (
                <span className="block text-xs text-muted-foreground">
                  Area · {visit.area}
                </span>
              )}
            </span>
          </span>
          <span id={`${details}-duration`}>
            <Duration ms={visit.elapsedMs} />
            {visit.ongoing && (
              <span className="block text-xs text-link">Ongoing</span>
            )}
          </span>
          <span id={`${details}-evidence`} className="text-[13px]">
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
          <VisitEvidence activity={activity} index={index} ticket={ticket} />
        </div>
      )}
    </div>
  );
};
