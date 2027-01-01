import Button from "@atlaskit/button/default/button";
import Checkbox from "@atlaskit/checkbox";
import { Pressable } from "@atlaskit/primitives/compiled";
import { token } from "@atlaskit/tokens";
import { memo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyView } from "@/components/EmptyView";
import type { Reports } from "@/types/reports";
import type { Snapshot, Ticket } from "@/types/workspace";
import { useDashboard } from "../context";
import { useTimeUnit } from "../Duration";
import { dateLabel, duration, statusColor } from "../format";
import { velocityRows } from "./rows";

const blue = statusColor("In development");
const green = statusColor("Done");
const purple = statusColor("Code review");
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const hour = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: "var(--ds-text-subtle)", fontSize: 12 },
};
const tooltip = {
  background: "var(--ds-surface-overlay)",
  border: "1px solid var(--ds-border)",
  borderRadius: 8,
  boxShadow: "var(--ds-shadow-overlay)",
};

export const UtilizationChart = ({
  rows,
}: {
  rows: { label: string; percent: number }[];
}) => (
  <div className="w-full overflow-x-auto">
    <div style={{ minWidth: rows.length * 96 }}>
      <ResponsiveContainer
        width="100%"
        height={240}
        initialDimension={{ width: 480, height: 240 }}
      >
        <ComposedChart data={rows} margin={{ left: 0, right: 16, top: 12 }}>
          <CartesianGrid vertical={false} stroke="var(--ds-border)" />
          <XAxis {...axis} dataKey="label" interval={0} />
          <YAxis
            {...axis}
            width={55}
            domain={[
              0,
              (max: number) => Math.max(110, Math.ceil(max / 10) * 10),
            ]}
            tickFormatter={(n) => `${n}%`}
          />
          <Tooltip
            contentStyle={tooltip}
            isAnimationActive={false}
            formatter={(p) => `${Number(p).toFixed(1)}%`}
          />
          <Bar
            dataKey="percent"
            name="Utilization"
            fill={blue}
            maxBarSize={60}
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
          <ReferenceLine
            y={100}
            stroke={token("color.chart.orange.bold")}
            strokeWidth={2}
            label={{
              value: "100% capacity",
              position: "insideTopRight",
              fill: "var(--ds-text)",
              fontSize: 12,
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  </div>
);
const line = {
  type: "stepAfter",
  strokeWidth: 2.5,
  isAnimationActive: false,
  dot: false,
} as const;
const dateTime = (at: number) => dateLabel(new Date(at).toISOString());
const timeline = {
  "Burndown chart": [["remaining", "Remaining", blue]],
  "Burnup chart": [
    ["scope", "Total scope", purple],
    ["done", "Completed", green],
  ],
  "Created vs. resolved": [
    ["created", "Created", blue],
    ["resolved", "Resolved", green],
  ],
} as const;

export const HistoryChart = ({
  data,
  name,
}: {
  data: Reports;
  name: keyof typeof timeline | "Cumulative flow diagram";
}) => {
  const flow = name === "Cumulative flow diagram";
  const latest = data.series[data.series.length - 1];
  const lines = flow ? [] : timeline[name];
  const [full, showFull] = useState(false);
  const hasLeadIn = data.series[0].scope === 0 && data.series.length > 2;
  const points = hasLeadIn && !full ? data.series.slice(1) : data.series;
  const start = points[0].at;
  const span = latest.at - start;
  const ticks =
    span === 0
      ? [start]
      : Array.from({ length: 6 }, (_, i) => start + (span * i) / 5);
  const format = span < 5 * 86400000 ? hour : day;
  return (
    <>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {flow ? (
          <strong>
            {latest.scope} tickets across {data.stages.length} stages
          </strong>
        ) : (
          lines.map(([key, label]) => (
            <span key={key}>
              {label} <strong>{latest[key]}</strong>
            </span>
          ))
        )}
        {hasLeadIn && (
          <div className="ml-auto">
            <Checkbox
              label="Show full sprint"
              isChecked={full}
              onChange={(e) => showFull(e.target.checked)}
            />
          </div>
        )}
      </div>
      <ResponsiveContainer
        width="100%"
        height={295}
        initialDimension={{ width: 480, height: 295 }}
      >
        <ComposedChart
          data={points}
          margin={{ top: 12, right: 28, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke="var(--ds-border)" />
          <XAxis
            {...axis}
            dataKey="at"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={ticks}
            tickFormatter={(at) => format.format(at)}
            minTickGap={20}
          />
          <YAxis {...axis} width={36} allowDecimals={false} />
          <Tooltip
            contentStyle={tooltip}
            labelFormatter={(at) => dateTime(Number(at))}
            isAnimationActive={false}
          />
          <Legend iconType="square" iconSize={9} />
          {flow
            ? data.stages.map((status, i) => (
                <Area
                  key={status}
                  type="stepAfter"
                  dataKey={`stages[${i}]`}
                  stackId="stages"
                  name={status}
                  fill={statusColor(status)}
                  fillOpacity={0.75}
                  stroke={statusColor(status)}
                  isAnimationActive={false}
                />
              ))
            : lines.map(([key, label, color]) => (
                <Line
                  key={key}
                  {...line}
                  dot={points.length === 1}
                  dataKey={key}
                  name={label}
                  stroke={color}
                  strokeDasharray={key === "scope" ? "6 4" : undefined}
                />
              ))}
        </ComposedChart>
      </ResponsiveContainer>
      <p className="text-xs text-muted-foreground">
        {name === "Created vs. resolved"
          ? "Cumulative tickets created and resolved in this period. Only the latest completion of each ticket still done at cutoff counts."
          : flow
            ? "Each band shows how many tickets occupied that status at each change."
            : "New tickets increase scope at creation. Reopened tickets return to remaining work."}
      </p>
    </>
  );
};

// Keep Recharts from replacing the focused point when the ticket dialog opens.
export const ControlChart = memo(
  ({
    data,
    items,
    open,
  }: {
    data: Reports;
    items: Ticket[];
    open: (ticket: Ticket) => void;
  }) => {
    const { unit } = useTimeUnit();
    const pretty = (ms: number) => duration(ms, unit);
    if (data.meanMs === null || data.deviationMs === null)
      return (
        <EmptyView
          kind="time"
          header="No cycle time data yet"
          description={
            data.missingCycleStarts
              ? "The completed tickets have no recorded active status before completion."
              : "Cycle time appears once a ticket enters active work and reaches final completion in this period."
          }
        />
      );
    const tickets = new Map(items.map((ticket) => [ticket.key, ticket]));
    return (
      <>
        <div className="flex flex-wrap gap-x-5 text-sm">
          <span>
            Mean cycle time <strong>{pretty(data.meanMs)}</strong>
          </span>
          <span>
            Standard deviation <strong>{pretty(data.deviationMs)}</strong>
          </span>
          <span>{data.cycles.length} measured</span>
          {data.missingCycleStarts > 0 && (
            <span>{data.missingCycleStarts} without a recorded start</span>
          )}
        </div>
        <ResponsiveContainer
          width="100%"
          height={290}
          initialDimension={{ width: 480, height: 290 }}
        >
          <ComposedChart
            data={data.cycles}
            margin={{ top: 12, right: 20, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--ds-border)" />
            <XAxis
              {...axis}
              dataKey="key"
              minTickGap={12}
              tick={{
                ...axis.tick,
                fill: token("color.link"),
                className: "cycle-key",
              }}
              onClick={({ value }) => {
                const ticket = tickets.get(value);
                if (ticket) open(ticket);
              }}
            />
            <YAxis
              {...axis}
              tickFormatter={pretty}
              width={unit === "Precise" ? "auto" : 78}
            />
            <Tooltip
              contentStyle={tooltip}
              isAnimationActive={false}
              formatter={(ms) => pretty(Number(ms))}
              labelFormatter={(key, items) =>
                items[0] ? `${key} · ${dateTime(items[0].payload.at)}` : key
              }
            />
            <ReferenceLine
              y={data.meanMs}
              stroke={purple}
              strokeDasharray="5 4"
            />
            <Line
              type="linear"
              name="Cycle time"
              dataKey="cycleMs"
              stroke={blue}
              activeDot={false}
              dot={({ cx, cy, payload }) => {
                const cycle: Reports["cycles"][number] = payload;
                const ticket = tickets.get(cycle.key);
                if (!ticket || cx == null || cy == null) return null;
                return (
                  <foreignObject x={cx - 12} y={cy - 12} width={24} height={24}>
                    <Pressable
                      data-cycle-point=""
                      aria-label={`Open ${ticket.key} · ${ticket.title} · Cycle time ${pretty(cycle.cycleMs)}`}
                      aria-haspopup="dialog"
                      onClick={() => open(ticket)}
                    >
                      <span
                        className="block size-2 rounded-full"
                        style={{ backgroundColor: blue }}
                      />
                    </Pressable>
                  </foreignObject>
                );
              }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
        <p className="text-xs text-muted-foreground">
          Cycle time runs from the first active status to final completion,
          including nights, weekends and rework. Tickets appear in completion
          order. The dashed line marks the mean. Select a point or ticket key to
          open its history.
        </p>
      </>
    );
  },
);

export const VelocityChart = ({ snapshot }: { snapshot: Snapshot }) => {
  const { snapshots = [], chooseScope } = useDashboard();
  const { rows, missing } = velocityRows(snapshots, snapshot.scope.project.id);
  const current = rows.find(
    (row) => row.sprintId === snapshot.scope.sprint?.id,
  );
  const unknown = rows.filter((row) => row.completedPoints == null);
  const partial = rows.filter((row) => row.unestimatedStories > 0);
  if (!rows.length)
    return (
      <EmptyView
        kind="reports"
        header="No velocity data yet"
        description={
          <>
            Refresh <strong>{snapshot.scope.project.name}</strong> from Jira to
            load team Story estimates. Velocity includes unassigned Stories and
            needs a dated sprint with at least one estimated Story.
            {missing.length > 0 && (
              <span className="mt-2 block text-muted-foreground">
                Missing data in {missing.join(", ")}.
              </span>
            )}
          </>
        }
        primaryAction={
          chooseScope && (
            <Button appearance="primary" onClick={chooseScope}>
              Track another sprint
            </Button>
          )
        }
      />
    );

  return (
    <>
      <p>
        Team velocity · {snapshot.scope.project.name} · All Stories, including
        unassigned
      </p>
      {current && (
        <p>
          <strong>
            {current.completedPoints == null
              ? `${current.estimatedPoints} estimated points`
              : `${current.completedPoints} of ${current.estimatedPoints} points completed`}
          </strong>
          {" · "}
          {current.label} · {current.estimatedStories} estimated{" "}
          {current.estimatedStories === 1 ? "Story" : "Stories"}
        </p>
      )}
      <ResponsiveContainer
        width="100%"
        height={270}
        initialDimension={{ width: 480, height: 270 }}
      >
        <ComposedChart data={rows}>
          <CartesianGrid vertical={false} stroke="var(--ds-border)" />
          <XAxis {...axis} dataKey="label" minTickGap={16} />
          <YAxis {...axis} width={36} />
          <Tooltip contentStyle={tooltip} isAnimationActive={false} />
          <Legend iconSize={10} />
          <Bar
            dataKey="estimatedPoints"
            name="Estimated points"
            fill={token("color.chart.neutral")}
            maxBarSize={56}
            radius={[5, 5, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="completedPoints"
            name="Completed points"
            fill={blue}
            maxBarSize={56}
            radius={[5, 5, 0, 0]}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
      {rows.length === 1 && (
        <p>Track one more sprint with estimates to compare velocity.</p>
      )}
      {missing.length > 0 && (
        <p>
          Missing sprint dates or Story estimates · {missing.join(", ")}.
          Refresh these sprints from Jira.
        </p>
      )}
      {partial.length > 0 && (
        <p>
          Stories without a usable estimate are excluded ·{" "}
          {partial
            .map((row) => `${row.label} (${row.unestimatedStories})`)
            .join(", ")}
        </p>
      )}
      {unknown.length > 0 && (
        <p>
          Completion history unavailable ·{" "}
          {unknown.map((row) => row.label).join(", ")}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Velocity counts points for Stories completed during the sprint.
        Estimates reflect the last refresh. Active sprint totals are
        provisional.
      </p>
    </>
  );
};
