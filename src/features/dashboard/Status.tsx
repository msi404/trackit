import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import Tooltip from "@atlaskit/tooltip";
import { cn } from "cn";
import { memo } from "react";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import { EmptyView } from "@/components/EmptyView";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { DoneIcon, ThemeIcon, ToDoIcon } from "@/lib/icons";
import type { Status, StatusCategory, Ticket } from "@/types/workspace";
import { currentVisit } from "./activity";
import { share, statusSeries, useHighlight } from "./chart";
import { useDashboard } from "./context";
import { Duration, useTimeUnit } from "./Duration";
import { duration, statusColor } from "./format";

// Jira's in-progress glyph is a half-filled circle. The Atlaskit icon
// named task-in-progress draws an arrow instead.
export const statusStyles = {
  toDo: { appearance: "neutral", Icon: ToDoIcon },
  inProgress: { appearance: "information", Icon: ThemeIcon },
  done: { appearance: "success", Icon: DoneIcon },
} as const;

// Old snapshots and the changelog only supply the status label.
export function statusCategoryForLabel(status: string): StatusCategory {
  switch (status.trim().toLowerCase()) {
    case "done":
    case "closed":
    case "resolved":
      return "done";
    case "to do":
    case "todo":
    case "open":
    case "new":
    case "backlog":
    case "pending":
    case "ready for development":
      return "toDo";
    default:
      return "inProgress";
  }
}

type Visit = Ticket["visits"][number];

export const useVisitCategory = (
  ticket: Ticket,
  visit: Visit = currentVisit(ticket),
) => {
  const { snapshot } = useDashboard();
  const saved = snapshot?.ticketDetails?.[ticket.key]?.statusCategory;
  if (saved && currentVisit(ticket).status === visit.status) return saved;
  return visit.completed ? "done" : statusCategoryForLabel(visit.status);
};

export const VisitBadge = ({
  ticket,
  visit = currentVisit(ticket),
}: {
  ticket: Ticket;
  visit?: Visit;
}) => {
  const category = useVisitCategory(ticket, visit);
  return <StatusBadge status={visit.status} category={category} />;
};

export const StatusBadge = ({
  status,
  category,
}: {
  status: Status;
  category?: StatusCategory | null;
}) => {
  const { appearance, Icon } =
    statusStyles[category ?? statusCategoryForLabel(status)];
  return (
    <Tooltip tag="span" content={status}>
      <Lozenge appearance={appearance} iconBefore={Icon} maxWidth="100%">
        {status}
      </Lozenge>
    </Tooltip>
  );
};

export const StatusBar = memo(
  ({
    totals,
    highlight,
    onVisit,
  }: {
    totals: Ticket["totals"];
    highlight?: ReturnType<typeof useHighlight<string>>;
    onVisit?: (index: number) => void;
  }) => {
    const { unit } = useTimeUnit();
    const { segments, total, config, data } = statusSeries(totals);
    if (!segments.length)
      return (
        <span>
          <span className="sr-only">No elapsed time</span>
          <span aria-hidden>—</span>
        </span>
      );
    return (
      <ChartContainer
        role="img"
        aria-label={segments
          .map((t) => `${t.status} ${duration(t.elapsedMs, unit)}`)
          .join(", ")}
        config={config}
        initialDimension={{
          width: highlight ? 620 : onVisit ? 346 : 140,
          height: highlight ? 28 : onVisit ? 14 : 8,
        }}
        className={cn(
          "aspect-auto w-full",
          highlight ? "h-[28px]" : onVisit ? "h-[14px]" : "h-2",
        )}
      >
        <BarChart
          data={data}
          layout="vertical"
          barCategoryGap={0}
          accessibilityLayer={false}
          margin={{ top: 0, bottom: 0, left: 0, right: 0 }}
        >
          <XAxis type="number" domain={[0, total]} hide />
          <YAxis type="category" hide />
          {!highlight && (
            <ChartTooltip
              shared={false}
              cursor={false}
              isAnimationActive={false}
              allowEscapeViewBox={{ x: true, y: true }}
              content={
                <ChartTooltipContent
                  hideLabel
                  formatter={(value, name) => (
                    <span>
                      {name} · {duration(Number(value), unit)} ·{" "}
                      {share(Number(value), total)}
                    </span>
                  )}
                />
              }
            />
          )}
          {segments.map(({ status, index }, i) => (
            <Bar
              key={index}
              name={onVisit ? `${index + 1}. ${status}` : status}
              stackId="time"
              dataKey={`s${i}`}
              fill={`var(--color-s${i})`}
              fillOpacity={
                highlight?.active && highlight.active !== status ? 0.28 : 1
              }
              radius={highlight ? 1 : 2}
              minPointSize={2}
              stroke="var(--ds-surface)"
              strokeWidth={1}
              cursor="pointer"
              isAnimationActive={false}
              onMouseEnter={highlight && (() => highlight.setPreview(status))}
              onMouseLeave={highlight?.clear}
              onClick={
                onVisit
                  ? (_, __, event) => {
                      if (!event.ctrlKey) onVisit(index);
                    }
                  : highlight && (() => highlight.toggle(status))
              }
            />
          ))}
        </BarChart>
      </ChartContainer>
    );
  },
);

export const TimeBreakdown = ({
  totals,
  totalMs,
  selected,
  select,
  detail = false,
}: {
  totals: Ticket["totals"];
  totalMs: number;
  selected?: string;
  select: (next?: string) => void;
  detail?: boolean;
}) => {
  const highlight = useHighlight(selected, select);
  const current = totals.find((item) => item.status === highlight.active);
  const { unit } = useTimeUnit();
  if (totalMs === 0)
    return <EmptyView compact kind="time" header="No elapsed time yet" />;
  return (
    <>
      <StatusBar totals={totals} highlight={highlight} />
      <ul
        className={
          detail ? "chart-legend detail-legend" : "chart-legend time-legend"
        }
      >
        {totals.map(({ status, elapsedMs }) => (
          <li key={status}>
            <Pressable
              {...highlight.handlers(status)}
              aria-label={`${status} · ${duration(elapsedMs, unit)}`}
              isDisabled={!elapsedMs}
            >
              <span className="legend-label">
                <span
                  className="chart-key"
                  style={{ background: statusColor(status) }}
                />
                {status}
              </span>
              <b>
                <Duration ms={elapsedMs} />
              </b>
            </Pressable>
          </li>
        ))}
      </ul>
      <div className="mt-3 text-xs text-muted-foreground" aria-live="polite">
        {current ? (
          <>
            <b className="font-semibold text-foreground">{current.status}</b> ·{" "}
            {duration(current.elapsedMs, unit)} ·{" "}
            {share(current.elapsedMs, totalMs)} of total time
          </>
        ) : detail ? (
          "Select a status to see its visits."
        ) : (
          "Select a status to see tickets that spent time there."
        )}
      </div>
    </>
  );
};
