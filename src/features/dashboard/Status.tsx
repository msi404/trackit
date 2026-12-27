import { memo } from "react";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import Lozenge, { type SemanticColor } from "@atlaskit/lozenge";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Pressable } from "@atlaskit/primitives/compiled";
import type { Status, Ticket } from "@/types/workspace";
import { cn } from "cn";
import { duration, statusColor } from "./format";
import { Duration, useTimeUnit } from "./Duration";
import { share, useHighlight } from "./chart";

const tones: Record<Status, SemanticColor> = {
  "In development": "information",
  "Code review": "discovery",
  "Ready for QA": "information",
  "In QA": "information",
  Pending: "warning",
  Done: "success",
  Closed: "success",
  Blocked: "danger",
  "Progress review": "discovery",
  "In Progress": "information",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <Lozenge
      appearance={Object.hasOwn(tones, status) ? tones[status] : "neutral"}
      maxWidth="100%"
    >
      {status}
    </Lozenge>
  );
}

export const StatusBar = memo(function StatusBar({
  totals,
  highlight,
  onVisit,
}: {
  totals: Ticket["totals"];
  highlight?: ReturnType<typeof useHighlight<string>>;
  onVisit?: (index: number) => void;
}) {
  const { unit } = useTimeUnit();
  const segments = totals
    .map(({ status, elapsedMs }, index) => ({ status, elapsedMs, index }))
    .filter((t) => t.elapsedMs > 0);
  if (!segments.length) return <span aria-label="No elapsed time">—</span>;
  const total = segments.reduce((sum, t) => sum + t.elapsedMs, 0);
  // Series keys are independent of user-supplied Jira names.
  const config = Object.fromEntries(
    segments.map(({ status }, i) => [
      "s" + i,
      { label: status, color: statusColor(status) },
    ]),
  );
  const data = [
    Object.fromEntries(
      segments.map(({ elapsedMs }, i) => ["s" + i, elapsedMs]),
    ),
  ];
  return (
    <ChartContainer
      role="img"
      aria-label={segments
        .map((t) => t.status + " " + duration(t.elapsedMs, unit))
        .join(", ")}
      config={config}
      initialDimension={{
        width: highlight ? 620 : onVisit ? 346 : 140,
        height: highlight ? 18 : onVisit ? 14 : 8,
      }}
      className={cn(
        "aspect-auto w-full",
        highlight ? "h-[18px]" : onVisit ? "h-[14px]" : "h-2",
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
            dataKey={"s" + i}
            fill={"var(--color-s" + i + ")"}
            fillOpacity={
              highlight?.active && highlight.active !== status ? 0.28 : 1
            }
            radius={2}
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
});

export function TimeBreakdown({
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
}) {
  const highlight = useHighlight(selected, select);
  const current = totals.find((item) => item.status === highlight.active);
  const { unit } = useTimeUnit();
  if (totalMs === 0)
    return <p className="text-sm text-muted-foreground">No elapsed time yet</p>;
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
              aria-label={status + " · " + duration(elapsedMs, unit)}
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
}
