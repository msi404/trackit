import Button from "@atlaskit/button/default/button";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import { Pressable } from "@atlaskit/primitives/compiled";
import { EmptyView } from "@/components/EmptyView";
import type { WorklogReport } from "@/types/workspace";
import { useDashboard } from "../context";
import { IssueTypeIcon } from "../IssueTypeIcon";
import { PagedList } from "../Pagination";
import { JiraLink } from "../TicketContext";
import { spent } from "./format";

export type WorklogEntry = WorklogReport["entries"][number];

export const EntryTable = ({
  entries,
  clearSearch,
  zone,
}: {
  entries: WorklogEntry[];
  clearSearch?: () => void;
  zone: string | null;
}) => {
  const { report, open } = useDashboard();
  const tickets = new Map(report.tickets.map((t) => [t.key, t]));
  const timeZone = zone ?? "UTC";
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "medium",
  });
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeStyle: "medium",
  });
  function timestamp(iso: string | null) {
    if (!iso) return <span className="text-muted-foreground">Unavailable</span>;
    const value = new Date(iso);
    return (
      <time dateTime={iso} className="block whitespace-normal text-[13px]">
        {date.format(value)}
        <span className="block text-muted-foreground">
          {time.format(value)}
        </span>
      </time>
    );
  }
  return (
    <PagedList items={entries} noun="entry" label="Worklog entries">
      {(page) => (
        <DynamicTableStateless
          label="Worklog entries"
          isFixedSize
          totalRows={entries.length}
          emptyView={
            <EmptyView
              compact
              kind={clearSearch ? "search" : "time"}
              header={
                clearSearch
                  ? "No worklogs match your search."
                  : "No worklog entries"
              }
              primaryAction={
                clearSearch && (
                  <Button onClick={clearSearch}>Clear search</Button>
                )
              }
            />
          }
          head={{
            cells: [
              { key: "ticket", content: "Ticket" },
              { key: "start", content: "Work started", width: 21 },
              { key: "logged", content: "Logged at", width: 26 },
              { key: "time", content: "Time spent", width: 17 },
            ],
          }}
          rows={page.map((entry) => {
            const ticket = tickets.get(entry.key);
            const changed =
              entry.updated && entry.updated !== entry.loggedAt
                ? new Date(entry.updated)
                : null;
            return {
              key: `${entry.key}-${entry.id}`,
              cells: [
                {
                  content: (
                    <div className="py-1">
                      {ticket ? (
                        <>
                          <Pressable
                            data-link="jira"
                            onClick={() => open(ticket)}
                            aria-label={`View ${entry.key}`}
                          >
                            <IssueTypeIcon item={ticket} />
                            <strong>{entry.key}</strong>
                          </Pressable>
                          <bdi
                            className="mt-0.5 line-clamp-2 whitespace-normal text-[13px] [overflow-wrap:anywhere]"
                            title={ticket.title}
                          >
                            {ticket.title}
                          </bdi>
                        </>
                      ) : (
                        <JiraLink issue={entry.key} label={entry.key} />
                      )}
                    </div>
                  ),
                },
                { content: timestamp(entry.started) },
                {
                  content: (
                    <>
                      {timestamp(entry.loggedAt)}
                      {changed && (
                        <time
                          className="block whitespace-normal text-xs text-muted-foreground"
                          dateTime={changed.toISOString()}
                        >
                          Updated {date.format(changed)} ·{" "}
                          {time.format(changed)}
                        </time>
                      )}
                    </>
                  ),
                },
                {
                  content: (
                    <div className="whitespace-normal">
                      <strong>{spent(entry.seconds)}</strong>
                      <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        <span className="sr-only">Worklog </span>#{entry.id}
                      </div>
                    </div>
                  ),
                },
              ],
            };
          })}
        />
      )}
    </PagedList>
  );
};
