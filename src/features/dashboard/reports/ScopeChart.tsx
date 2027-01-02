import Button from "@atlaskit/button/default/button";
import Checkbox from "@atlaskit/checkbox";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import { token } from "@atlaskit/tokens";
import { useState } from "react";
import { Area, Legend, Line } from "recharts";
import { EmptyView } from "@/components/EmptyView";
import type { Reports } from "@/types/reports";
import type { Snapshot } from "@/types/workspace";
import { useDashboard } from "../context";
import { dateLabel } from "../format";
import { PagedList } from "../Pagination";
import { HistoryPlot, stepMarkers } from "./Charts";
import { legend } from "./chartTheme";
import { scopePoints } from "./rows";
import { TicketLink } from "./TicketReports";
import { useTicketRow } from "./useTicketRow";

const bands = [
  ["tasks", "Tasks", token("color.chart.brand")],
  ["stories", "User stories", token("color.chart.green.bold")],
  ["subtasks", "Subtasks", token("color.chart.orange.bold")],
] as const;

const ideal = () => 0;

export const ScopeChart = ({
  data,
  snapshot,
}: {
  data: Reports["scopeChart"];
  snapshot: Snapshot;
}) => {
  const [expanded, setExpanded] = useState(false);
  const [full, showFull] = useState(false);
  const ticketRow = useTicketRow();
  const { loadingSection } = useDashboard();
  const sprint = snapshot.scope.sprint;
  if (!sprint || !data) {
    return (
      <EmptyView
        kind="sprint"
        header={sprint ? "Sprint history unavailable" : "Choose a sprint"}
        description={
          sprint
            ? "Refresh from Jira to load the sprint start and membership history. Closed sprints also need a close date."
            : "Select a sprint to see tasks, user stories and subtasks added after it started."
        }
      />
    );
  }
  const { series, additions, unknown } = data;
  const incomplete = unknown > 0 || snapshot.excluded.length > 0;
  const showActual = !incomplete || additions.length > 0;
  const estimated = additions.filter((a) => a.earliest).length;
  const points = scopePoints(series, full);
  const latest = series[series.length - 1];
  const tickets = new Map(snapshot.report.tickets.map((t) => [t.key, t]));
  const rows = additions.flatMap((addition) => {
    const ticket = tickets.get(addition.key);
    return ticket ? [{ ...addition, ticket }] : [];
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
        <strong>
          {showActual
            ? `${incomplete ? "At least " : ""}${latest.total} added`
            : "Addition count unavailable"}
        </strong>
        {showActual &&
          bands.map(([key, label]) => (
            <span key={key}>
              {label} <strong>{latest[key]}</strong>
            </span>
          ))}
        {series.length > 2 && (
          <div className="ml-auto">
            <Checkbox
              label="Show full sprint"
              isChecked={full}
              onChange={(e) => showFull(e.target.checked)}
            />
          </div>
        )}
      </div>
      {(incomplete || estimated > 0) && (
        <p role="status">
          {estimated > 0 &&
            `For ${estimated} ${estimated === 1 ? "ticket" : "tickets"}, the chart uses creation time as the earliest possible entry. `}
          {unknown > 0 &&
            `Missing type or sprint history leaves ${unknown} ${unknown === 1 ? "ticket" : "tickets"} uncounted. `}
          {loadingSection === "scope" && "Checking sprint history…"}
        </p>
      )}
      <HistoryPlot points={points}>
        <Legend {...legend} />
        {showActual &&
          bands.map(([key, label, color]) => (
            <Area
              key={key}
              type="stepAfter"
              stackId="added"
              dataKey={key}
              name={label}
              legendType="square"
              fill={color}
              fillOpacity={0.72}
              stroke="none"
              isAnimationActive={false}
            />
          ))}
        {showActual && (
          <Line
            dataKey="total"
            name={incomplete ? "Known additions" : "Actual additions"}
            legendType="plainline"
            type="stepAfter"
            stroke={token("color.chart.purple.bolder")}
            strokeWidth={2}
            dot={stepMarkers(
              points,
              "total",
              token("color.chart.purple.bolder"),
            )}
            isAnimationActive={false}
          />
        )}
        <Line
          dataKey={ideal}
          name="Ideal scope"
          legendType="plainline"
          stroke={token("color.text")}
          strokeWidth={2}
          strokeDasharray="7 5"
          dot={false}
          activeDot={false}
          isAnimationActive={false}
        />
      </HistoryPlot>
      <p className="text-xs text-muted-foreground">
        The dashed guideline stays at zero for an unchanged sprint.{" "}
        {showActual
          ? "The solid line steps up once per task, user story or subtask first added after sprint start."
          : "The total will appear when sprint history is available. Refresh from Jira to try again."}{" "}
        Bugs and user feedback are excluded.
        {additions.some((a) => a.inferred && !a.earliest) &&
          " Some dates are inferred from creation or parent sprint history."}
      </p>
      {additions.length > 0 && (
        <div>
          <Button
            appearance="subtle"
            spacing="compact"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Hide additions" : "Show additions"}
          </Button>
        </div>
      )}
      {expanded && additions.length > 0 && (
        <PagedList items={rows} noun="ticket" label="Sprint additions">
          {(page) => (
            <DynamicTableStateless
              label="Sprint additions"
              head={{
                cells: [
                  { content: "Ticket" },
                  { content: "Type" },
                  { content: "Added to sprint" },
                ],
              }}
              rows={page.map(({ ticket, at, inferred, earliest }) => ({
                ...ticketRow(ticket),
                cells: [
                  { content: <TicketLink ticket={ticket} /> },
                  { content: ticket.issueType },
                  {
                    content: (
                      <>
                        {dateLabel(at)}
                        {inferred && (
                          <div>
                            {earliest
                              ? "Earliest possible · created"
                              : "Inferred date"}
                          </div>
                        )}
                      </>
                    ),
                  },
                ],
              }))}
            />
          )}
        </PagedList>
      )}
    </>
  );
};
