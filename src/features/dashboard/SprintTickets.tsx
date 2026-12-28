import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import type { Insights, Ticket } from "@/types/workspace";
import { PagedList } from "./Pagination";
import { Duration } from "./Duration";
import { IssueTypeIcon } from "./IssueTypeIcon";
import { dateLabel } from "./format";
import { StatusBadge } from "./Status";

export function SprintTickets({
  data,
  tickets,
  onOpen,
}: {
  data: Insights;
  tickets: Ticket[];
  onOpen: (ticket: Ticket) => void;
}) {
  const byKey = new Map(tickets.map((ticket) => [ticket.key, ticket]));
  const rows = data.items.flatMap((item) => {
    const ticket = byKey.get(item.key);
    const visit = ticket?.visits[item.visitIndex];
    return ticket && visit ? [{ item, ticket, visit }] : [];
  });
  const attention = rows.filter(({ item }) => item.reasons.length > 0);
  const groups = [
    { label: "Needs attention", items: attention },
    { label: "Remaining", items: rows.filter(({ visit }) => !visit.completed) },
    { label: "Done", items: rows.filter(({ visit }) => visit.completed) },
    { label: "All tickets", items: rows },
  ];

  return (
    <Tabs id="sprint-tickets" defaultSelected={attention.length ? 0 : 3}>
      <SegmentedTabList>
        {groups.map(({ label, items }) => (
          <Tab key={label}>
            {label} ({items.length})
          </Tab>
        ))}
      </SegmentedTabList>
      {groups.map(({ label, items }) => (
        <TabPanel key={label}>
          <div className="w-full min-w-0 pt-2">
            <PagedList items={items} noun="ticket" label={label} alwaysShow>
              {(rows) => (
                <DynamicTableStateless
                  totalRows={items.length}
                  label={label}
                  isFixedSize
                  emptyView={
                    <p className="py-4 text-sm text-muted-foreground">
                      No matching tickets in this snapshot.
                    </p>
                  }
                  head={{
                    cells: [
                      { key: "ticket", content: "Ticket" },
                      { key: "status", content: "Status", width: 20 },
                      { key: "since", content: "Entered status", width: 24 },
                      { key: "elapsed", content: "Time in status", width: 15 },
                      { key: "points", content: "Points", width: 9 },
                    ],
                  }}
                  rows={rows.map(({ item, ticket, visit }) => ({
                    key: item.key,
                    cells: [
                      {
                        content: (
                          <div className="insight-ticket">
                            <Pressable
                              onClick={() => onOpen(ticket)}
                              title={ticket.title}
                            >
                              <span className="flex items-center gap-1.5">
                                <IssueTypeIcon item={ticket} />
                                <strong className="text-link">
                                  {item.key}
                                </strong>
                              </span>
                              <bdi className="line-clamp-2 break-words whitespace-normal">
                                {ticket.title}
                              </bdi>
                            </Pressable>
                          </div>
                        ),
                      },
                      {
                        content: (
                          <div className="flex flex-wrap gap-1">
                            <StatusBadge status={visit.status} />
                            {item.reasons
                              .filter(
                                (reason) =>
                                  reason.toLowerCase() !==
                                  visit.status.toLowerCase(),
                              )
                              .map((reason) => (
                                <Lozenge key={reason} appearance="warning">
                                  {reason}
                                </Lozenge>
                              ))}
                          </div>
                        ),
                      },
                      {
                        content: (
                          <time
                            className="whitespace-normal text-[13px]"
                            dateTime={visit.at}
                          >
                            {dateLabel(visit.at)}
                          </time>
                        ),
                      },
                      {
                        content:
                          item.elapsedMs === null ? (
                            "—"
                          ) : (
                            <Duration ms={item.elapsedMs} />
                          ),
                      },
                      { content: item.points ?? "—" },
                    ],
                  }))}
                />
              )}
            </PagedList>
          </div>
        </TabPanel>
      ))}
    </Tabs>
  );
}
