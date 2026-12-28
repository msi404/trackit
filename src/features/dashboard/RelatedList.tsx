import { ChevronRightIcon } from "@/lib/icons";
import { useLocation } from "@tanstack/react-router";
import { ButtonItem } from "@atlaskit/menu";
import EmptyState from "@atlaskit/empty-state";
import { useDashboard } from "./context";
import { PageControls, PagedList, usePage } from "./Pagination";
import { Duration } from "./Duration";
import { Discussion } from "./Discussion";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { LinkedWorkItems } from "./LinkedWorkItems";
import { ticketActivity } from "./activity";

export default function RelatedList() {
  const pending = useLocation({
    select: (location) => location.pathname === "/pending",
  });
  const { report, open, sample, activityDate } = useDashboard();
  const tickets = report.tickets.filter((ticket) =>
    pending ? ticket.visits.some((visit) => visit.reason) : ticket.links.length,
  );
  const page = usePage(tickets);
  const label = pending ? "Pending review" : "Linked work";
  return (
    <section className="panel related-list flex min-h-64 flex-col">
      <p className="shrink-0 px-5 py-4 text-muted-foreground">
        {pending
          ? sample
            ? "Sample categories are shown with the comments used to explain each return. Suggestions have no impact on your KPI."
            : "Trackit reviews the full discussion on this device. Each return shows the comments behind its suggested reason. The affected area indicates where to investigate. Suggestions never assign blame or deduct points."
          : "Linked work adds time to your totals only when it also qualifies as one of your tickets."}
      </p>
      <div
        key={page.offset + "-" + page.controls.page.pageSize}
        role="region"
        aria-label={label + " tickets"}
        tabIndex={0}
        className="min-h-0 grow overflow-y-auto overscroll-contain border-t focus-visible:-outline-offset-2"
      >
        {!tickets.length && (
          <EmptyState header="No matching tickets in this scope." />
        )}
        {page.items.map((ticket) => {
          const activity = pending ? ticketActivity(ticket) : null;
          return (
            <article
              className="border-t px-2 py-3 first:border-t-0"
              key={ticket.key}
            >
              <ButtonItem
                onClick={() => open(ticket)}
                shouldTitleWrap
                iconBefore={
                  <span className="inline-flex items-center gap-1.5 text-link">
                    <IssueTypeIcon item={ticket} />
                    <span>{ticket.key}</span>
                  </span>
                }
                iconAfter={<ChevronRightIcon label="" />}
              >
                <strong>{ticket.title}</strong>
              </ButtonItem>
              <div className="space-y-4 px-3 pt-2 pb-2">
                {activity ? (
                  <PagedList
                    label={"Pending visits for " + ticket.key}
                    noun="visit"
                    items={activity.groups.filter(
                      (group) => group.visit.reason,
                    )}
                  >
                    {(visits) =>
                      visits.map((group) => {
                        const { visit, index: i } = group;
                        return (
                          <div key={i} className="mt-4 first:mt-0">
                            <p className="text-[13px] text-muted-foreground">
                              {activityDate(visit.at)} ·{" "}
                              {i > 0 && ticket.visits[i - 1].status + " → "}
                              Pending · <Duration ms={visit.elapsedMs} />
                            </p>
                            <Discussion
                              group={group}
                              ticket={ticket}
                              sources={activity.sources}
                              paginate
                            />
                          </div>
                        );
                      })
                    }
                  </PagedList>
                ) : (
                  <LinkedWorkItems ticket={ticket} />
                )}
              </div>
            </article>
          );
        })}
      </div>
      {tickets.length > 0 && (
        <div className="shrink-0 border-t px-5 pb-3">
          <PageControls
            {...page.controls}
            noun="ticket"
            alwaysShow
            label={label}
          />
        </div>
      )}
    </section>
  );
}
