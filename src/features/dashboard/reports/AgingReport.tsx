import Button from "@atlaskit/button/default/button";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import { useState } from "react";
import { EmptyView } from "@/components/EmptyView";
import type { Reports } from "@/types/reports";
import { useDashboard } from "../context";
import { Duration } from "../Duration";
import { PagedList } from "../Pagination";
import { StatusBadge, VisitBadge } from "../Status";
import { Indicator } from "./Indicator";
import { TicketLink } from "./TicketReports";
import { useTicketRow } from "./useTicketRow";

const levels = {
  High: "danger",
  Medium: "warning",
  Low: "success",
  Unrated: "neutral",
} as const;

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const Thresholds = ({ rules }: { rules: Reports["wipThresholds"] }) => (
  <div className="panel p-3">
    <DynamicTableStateless
      label="Risk thresholds"
      head={{
        cells: [
          { content: "Status" },
          { content: <Indicator tone="success">Healthy</Indicator> },
          { content: <Indicator tone="warning">Warning</Indicator> },
          { content: <Indicator tone="danger">Critical</Indicator> },
        ],
      }}
      rows={rules.map(({ status, healthyDays, warningDays }) => ({
        key: status,
        cells: [
          { content: <StatusBadge status={status} /> },
          { content: `≤ ${days(healthyDays)}` },
          { content: `> ${healthyDays} to ${days(warningDays)}` },
          { content: `> ${days(warningDays)}` },
        ],
      }))}
    />
    <p className="pt-2 text-xs text-muted-foreground">
      Each day is 24 continuous hours. Statuses without a threshold are unrated.
      Risk has no effect on KPI scores.
    </p>
  </div>
);

export const AgingReport = ({ data }: { data: Reports }) => {
  const { report } = useDashboard();
  const ticketRow = useTicketRow();
  const [expanded, setExpanded] = useState(false);
  const tickets = new Map(report.tickets.map((t) => [t.key, t]));
  const rows = data.aging.flatMap((item) => {
    const ticket = tickets.get(item.key);
    const visit = ticket?.visits[item.visitIndex];
    return ticket && visit
      ? [{ ticket, visit, item, risk: item.risk ?? ("Unrated" as const) }]
      : [];
  });
  if (!rows.length)
    return (
      <EmptyView
        kind="time"
        header="No active tickets at the reporting cutoff"
        description="Tickets appear here once work starts and leave when they are completed."
      />
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <strong>{rows.length} active</strong>
        {(["High", "Medium", "Low", "Unrated"] as const).map((risk) => {
          const count = rows.filter((row) => row.risk === risk).length;
          return risk === "Unrated" && !count ? null : (
            <Indicator key={risk} tone={levels[risk]}>
              {count} {risk.toLowerCase()}
            </Indicator>
          );
        })}
        <div className="ml-auto">
          <Button
            appearance="subtle"
            spacing="compact"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Hide thresholds" : "Show thresholds"}
          </Button>
        </div>
      </div>
      {expanded && <Thresholds rules={data.wipThresholds} />}
      <PagedList items={rows} noun="ticket" label="Aging work">
        {(page) => (
          <DynamicTableStateless
            label="Aging work"
            isFixedSize
            head={{
              cells: [
                { content: "Ticket" },
                {
                  content: (
                    <span className="whitespace-normal">Current status</span>
                  ),
                  width: 21,
                },
                {
                  content: (
                    <span className="whitespace-normal">Total work age</span>
                  ),
                  width: 16,
                },
                {
                  content: (
                    <span className="whitespace-normal">
                      Time in current status
                    </span>
                  ),
                  width: 21,
                },
                { content: "Risk", width: 14 },
              ],
            }}
            rows={page.map(({ ticket, visit, item, risk }) => ({
              ...ticketRow(ticket),
              cells: [
                { content: <TicketLink ticket={ticket} /> },
                { content: <VisitBadge ticket={ticket} visit={visit} /> },
                { content: <Duration ms={item.ageMs} /> },
                { content: <Duration ms={item.inStatusMs} /> },
                { content: <Indicator tone={levels[risk]}>{risk}</Indicator> },
              ],
            }))}
          />
        )}
      </PagedList>
      <p className="text-xs text-muted-foreground">
        Total work age starts when work begins or resumes after reopening. Risk
        depends on time in the current status. Moving to a new status restarts
        that timer.
      </p>
    </>
  );
};
