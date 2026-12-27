import { ChevronRightIcon } from "@/lib/icons";
import { useLocation } from "@tanstack/react-router";
import { ButtonItem } from "@atlaskit/menu";
import EmptyState from "@atlaskit/empty-state";
import { useDashboard } from "./context";
import { Duration } from "./Duration";
import { Discussion } from "./Discussion";
import { Relationship } from "./TicketContext";
import { ticketActivity } from "./activity";

export default function RelatedList() {
  const pending = useLocation({
    select: (location) => location.pathname === "/pending",
  });
  const { report, open, sample, activityDate } = useDashboard();
  const tickets = report.tickets.filter((ticket) =>
    pending ? ticket.visits.some((visit) => visit.reason) : ticket.links.length,
  );
  return (
    <section className="panel">
      <p className="px-5 py-4 text-muted-foreground">
        {pending
          ? sample
            ? "Sample categories are shown with the comments used to explain each return. Suggestions have no impact on your KPI."
            : "Trackit reviews the full discussion on this device. Each return shows the comments behind its suggested reason. The affected area indicates where to investigate. Suggestions never assign blame or deduct points."
          : "Linked tickets provide context. Their hours are excluded from your totals."}
      </p>
      {!tickets.length && (
        <EmptyState header="No matching tickets in this scope." />
      )}
      {tickets.map((ticket) => {
        const activity = pending ? ticketActivity(ticket) : null;
        return (
          <article className="border-t px-2 py-3" key={ticket.key}>
            <ButtonItem
              onClick={() => open(ticket)}
              shouldTitleWrap
              iconBefore={<span className="text-link">{ticket.key}</span>}
              iconAfter={<ChevronRightIcon label="" />}
            >
              <strong>{ticket.title}</strong>
            </ButtonItem>
            <div className="space-y-4 px-3 pt-2 pb-2">
              {activity
                ? activity.groups.map((group, i) => {
                    const { visit } = group;
                    return (
                      visit.reason && (
                        <div key={i}>
                          <p className="text-[13px] text-muted-foreground">
                            {activityDate(visit.at)} ·{" "}
                            {i > 0 && ticket.visits[i - 1].status + " → "}
                            Pending · <Duration ms={visit.elapsedMs} />
                          </p>
                          <Discussion
                            group={group}
                            ticket={ticket}
                            sources={activity.sources}
                          />
                        </div>
                      )
                    );
                  })
                : ticket.links.map((item, index) => (
                    <Relationship key={item.key + index} item={item} />
                  ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}
