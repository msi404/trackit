import Heading from "@atlaskit/heading";
import { MetricText } from "@atlaskit/primitives/compiled";
import ProgressBar from "@atlaskit/progress-bar";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyView } from "@/components/EmptyView";
import type { Insights, Sprint } from "@/types/workspace";
import { useDashboard } from "./context";
import { dateLabel, statusColor } from "./format";
import { SprintTickets } from "./SprintTickets";
import "./insights.css";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const blue = statusColor("In development");
const grey = statusColor("To Do");

const Burndown = ({ data, unit }: { data: Insights; unit: string }) => {
  const remaining = number.format(data.total - data.done);
  return (
    <section className="panel summary-card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <Heading size="small" as="h2">
          Sprint burndown
        </Heading>
        <span className="text-xs text-muted-foreground">
          {number.format(data.done)} {unit} done, {remaining} to go
        </span>
      </div>
      {data.burndown.length ? (
        <>
          <div
            className="h-[190px] text-xs"
            role="img"
            aria-label={`Remaining work through ${dateLabel(data.through)}, ${remaining} ${unit}`}
          >
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 430, height: 190 }}
            >
              <ComposedChart
                data={data.burndown}
                margin={{ top: 6, right: 20, bottom: 0, left: 0 }}
              >
                <CartesianGrid vertical={false} stroke="var(--ds-border)" />
                <XAxis
                  dataKey="at"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  ticks={Array.from({ length: 6 }, (_, index) => {
                    const first = data.burndown[0].at;
                    return (
                      first +
                      ((data.burndown[data.burndown.length - 1].at - first) *
                        index) /
                        5
                    );
                  })}
                  tickFormatter={(at) => day.format(at)}
                  minTickGap={16}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--ds-text-subtle)" }}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 20, 40, 60, 80, 100]}
                  interval={0}
                  tickFormatter={(value) => `${value}%`}
                  width={42}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--ds-text-subtle)" }}
                />
                <Tooltip
                  isAnimationActive={false}
                  content={({ active, payload }) => {
                    const point = payload?.[0]?.payload as
                      | Insights["burndown"][number]
                      | undefined;
                    return active && point ? (
                      <div className="insights-tooltip">
                        <strong>
                          {dateLabel(new Date(point.at).toISOString())}
                        </strong>
                        {point.remaining !== null && (
                          <p>
                            {number.format(point.remaining)} {unit} remaining
                          </p>
                        )}
                        {point.guideline !== null && (
                          <p>Guideline {Math.round(point.guideline)}%</p>
                        )}
                      </div>
                    ) : null;
                  }}
                />
                <Area
                  name="Remaining work"
                  dataKey="percent"
                  type="stepAfter"
                  stroke={blue}
                  fill={blue}
                  strokeWidth={2.5}
                  fillOpacity={0.2}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="guideline"
                  name="Guideline"
                  type="linear"
                  stroke={grey}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <ReferenceLine
                  x={Date.parse(data.through)}
                  stroke="var(--ds-border-bold)"
                  strokeDasharray="3 3"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-4 text-xs text-muted-foreground">
            {[
              [blue, "Remaining work"],
              [grey, "Guideline"],
            ].map(([color, label]) => (
              <span key={label} className="inline-flex items-center gap-1">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: color }}
                />
                {label}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Uses current sprint membership and{" "}
            {data.points ? "estimates" : "ticket counts"}. Created and reopened
            tickets add work. The dashed line marks the reporting cutoff.
          </p>
        </>
      ) : (
        <EmptyView
          compact
          kind="reports"
          header="Burndown unavailable"
          description="Burndown needs a started sprint with valid dates and a recorded close time for closed sprints."
        />
      )}
    </section>
  );
};

const Progress = ({ data, sprint }: { data: Insights; sprint: Sprint }) => {
  const details = sprint.details;
  const dates = [
    [
      details?.state === "future" ? "Planned start" : "Start",
      details?.startDate,
    ],
    ["Planned end", details?.endDate],
    ...(details?.state === "closed" ? [["Closed", details.completeDate]] : []),
  ] as const;
  return (
    <section className="panel summary-card gap-3">
      <Heading size="small" as="h2">
        Sprint progress
      </Heading>
      {data.percent !== null ? (
        <>
          <MetricText size="large">
            {number.format(data.percent)}% done
          </MetricText>
          <ProgressBar
            value={data.percent / 100}
            appearance="success"
            ariaLabel={data.points ? "Completed points" : "Completed tickets"}
          />
        </>
      ) : (
        <p>Progress unavailable</p>
      )}
      <div className="text-[13px]">
        <strong>
          {data.doneCount} of {data.count} tickets done
        </strong>
        <p className="mt-1 text-muted-foreground">
          {data.points
            ? `${number.format(data.done)} of ${number.format(data.total)} story points completed`
            : "Using ticket counts because estimates are missing, ambiguous or all zero."}
        </p>
      </div>
      {data.plannedTimePercent !== null && (
        <div className="grid gap-2 text-[13px]">
          <span>
            {number.format(data.plannedTimePercent)}% of planned time elapsed
          </span>
          <ProgressBar
            value={Math.min(data.plannedTimePercent / 100, 1)}
            ariaLabel="Planned time elapsed"
          />
        </div>
      )}
      <dl className="mt-auto grid gap-2 border-t pt-3 text-[13px]">
        {dates.map(([label, date]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right">
              {date ? (
                <time dateTime={date}>{dateLabel(date)}</time>
              ) : (
                "Unavailable"
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

const SprintInsights = () => {
  const { snapshot, report, open } = useDashboard();
  const sprint = snapshot?.scope.sprint;
  if (!sprint) {
    return (
      <EmptyView
        kind="sprint"
        header="Select a sprint to see insights"
        description="Choose a saved sprint from the Sprint menu above. Use the + button to track another sprint when connected to Jira."
      />
    );
  }
  const data = snapshot.insights;
  if (!data) {
    return (
      <EmptyView
        kind="sprint"
        header="Sprint insights unavailable"
        description="Refresh from Jira to update this snapshot."
      />
    );
  }
  if (!data.count) {
    return (
      <EmptyView
        kind="sprint"
        header="No assigned tickets with complete history for this sprint."
      />
    );
  }
  const past = sprint.details?.state === "closed";
  return (
    <div className="grid grid-cols-1 gap-4 [container-type:inline-size]">
      <p className="text-[13px] text-muted-foreground">
        {sprint.name} · <strong>{data.doneCount} completed</strong> ·{" "}
        {data.count - data.doneCount} incomplete
        {snapshot.excluded.length > 0 && " · Partial history coverage"}
      </p>
      <div className="insight-summary">
        <Progress data={data} sprint={sprint} />
        <Burndown data={data} unit={data.points ? "points" : "tickets"} />
      </div>
      <section className="min-w-0 pt-1">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Heading size="small" as="h2">
            Your tickets
          </Heading>
          <span className="text-[13px] text-muted-foreground">
            Status as of{" "}
            <time dateTime={data.through}>{dateLabel(data.through)}</time>
          </span>
        </div>
        {(data.flagsMissing || past) && (
          <p className="mb-2 text-xs text-muted-foreground">
            {past
              ? "Historical flags unavailable."
              : "Jira flag data is incomplete."}
          </p>
        )}
        <SprintTickets data={data} tickets={report.tickets} onOpen={open} />
      </section>
    </div>
  );
};

export default SprintInsights;
