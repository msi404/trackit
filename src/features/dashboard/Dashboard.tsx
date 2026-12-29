import { useState, type ReactNode } from "react";
import Heading from "@atlaskit/heading";
import { MetricText, Pressable } from "@atlaskit/primitives/compiled";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRightIcon,
  ClockIcon,
  CommentIcon,
  ScorecardIcon,
  WorkItemsIcon,
} from "@/lib/icons";
import type { WorklogReport } from "@/types/workspace";
import type { Scorecard } from "@/types/kpi";
import { useDashboard } from "./context";
import { currentStatusCounts } from "./activity";
import { duration, reasonColors, statusColor } from "./format";
import { share } from "./chart";
import { ColoredProgressBar } from "./ColoredProgressBar";
import { progressColor, spent } from "./worklog/format";
import { metricNames, scoreBands } from "./kpi/metrics";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function Figure({
  label,
  value,
  detail,
  to,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  detail: string;
  to: "/" | "/worklog" | "/pending" | "/kpi";
  icon: typeof ClockIcon;
}) {
  const { filter } = useDashboard();
  return (
    <Link
      to={to}
      onClick={() => {
        if (to === "/") filter("");
      }}
      className="panel flex min-w-0 flex-col gap-1.5 p-4 text-foreground hover:border-link hover:no-underline"
    >
      <span className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <Icon label="" size="small" />
        {label}
        <span className="ml-auto text-link">
          <ArrowRightIcon label="" size="small" />
        </span>
      </span>
      <MetricText size="large">{value}</MetricText>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </Link>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="m-auto py-6 text-center text-[13px] text-muted-foreground">
      {children}
    </p>
  );
}

function LoggedTime({ logs }: { logs?: WorklogReport | null }) {
  if (!logs) return <Notice>Refresh from Jira to load worklogs.</Notice>;
  const data = Object.entries(logs.days)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, total]) => ({
      date,
      ...total,
      hours: total.seconds / 3600,
      fill: total.targetSeconds
        ? progressColor(total.seconds / total.targetSeconds)
        : "var(--ds-chart-brand)",
    }));
  const target = data[0]?.targetSeconds;
  return (
    <>
      {logs.unavailable.length > 0 && (
        <p className="my-1 text-[13px] text-muted-foreground">
          Partial totals · {logs.unavailable.length}{" "}
          {logs.unavailable.length === 1 ? "ticket" : "tickets"} unavailable
        </p>
      )}
      {data.length ? (
        <>
          <div className="mb-3 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
            <span>Days with entries · {logs.timezone ?? "UTC"}</span>
            {target && <span>{spent(target)} daily target</span>}
          </div>
          <div className="my-auto h-[165px] text-xs">
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 360, height: 165 }}
            >
              <BarChart
                data={data}
                margin={{ top: 18, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="var(--ds-border)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(date) => day.format(new Date(date))}
                  tickLine={false}
                  minTickGap={18}
                  tick={{ fill: "var(--ds-text-subtle)" }}
                  axisLine={false}
                />
                <YAxis
                  width={42}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--ds-text-subtle)" }}
                  allowDecimals={false}
                  tickFormatter={(n) => number.format(n) + "h"}
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ fill: "var(--ds-background-neutral)" }}
                  content={({ active, payload }) => {
                    const item = payload?.[0]?.payload as
                      | (typeof data)[number]
                      | undefined;
                    return active && item ? (
                      <div className="rounded bg-popover px-3 py-2 shadow">
                        <strong>{item.date}</strong>
                        <p>
                          {spent(item.seconds)} · {item.count}{" "}
                          {item.count === 1 ? "entry" : "entries"}
                        </p>
                      </div>
                    ) : null;
                  }}
                />
                <Bar
                  name="Time logged"
                  dataKey="hours"
                  label={
                    data.length <= 5
                      ? {
                          position: "top",
                          fill: "var(--ds-text-subtle)",
                          formatter: (value: unknown) =>
                            spent(Math.round(Number(value) * 3600)),
                        }
                      : false
                  }
                  maxBarSize={52}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                {target && (
                  <ReferenceLine
                    y={target / 3600}
                    ifOverflow="extendDomain"
                    stroke="var(--ds-border-bold)"
                    strokeDasharray="5 4"
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <Notice>
          {logs.unavailable.length
            ? "No entries available from the readable tickets."
            : "No entries in this period."}
        </Notice>
      )}
    </>
  );
}

type Slice = { name: string; count: number; fill: string; open: () => void };

function Distribution({
  items,
  total,
  noun,
}: {
  items: Slice[];
  total: number;
  noun: string;
}) {
  const [preview, setPreview] = useState<string>();
  const active = items.find((item) => item.name === preview);
  const data = items.map((item) => ({
    ...item,
    cursor: "pointer",
    fillOpacity: !active || item === active ? 1 : 0.3,
  }));
  const clear = () => setPreview(undefined);
  const unit = (count: number) => (count === 1 ? noun.slice(0, -1) : noun);
  return (
    <div className="my-auto flex flex-wrap items-center justify-around gap-4">
      <div className="relative" aria-hidden="true">
        <PieChart width={132} height={132} accessibilityLayer={false}>
          <Pie
            data={data}
            dataKey="count"
            nameKey="name"
            innerRadius={48}
            outerRadius={64}
            startAngle={90}
            endAngle={-270}
            paddingAngle={2}
            cornerRadius={3}
            stroke="none"
            isAnimationActive={false}
            onClick={(_, i) => items[i].open()}
            onMouseEnter={(_, i) => setPreview(items[i].name)}
            onMouseLeave={clear}
          />
        </PieChart>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <MetricText size="medium">{active?.count ?? total}</MetricText>
          <span className="text-xs text-muted-foreground">
            {active ? share(active.count, total) : unit(total)}
          </span>
        </div>
      </div>
      <ul className="chart-legend min-w-40 flex-1">
        {items.map((item) => (
          <li key={item.name}>
            <Pressable
              aria-label={
                "Show " +
                item.name +
                " · " +
                item.count +
                " " +
                unit(item.count)
              }
              data-highlighted={item === active}
              onMouseEnter={() => setPreview(item.name)}
              onMouseLeave={clear}
              onFocus={() => setPreview(item.name)}
              onBlur={clear}
              onClick={item.open}
            >
              <span className="chart-key" style={{ background: item.fill }} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.name}
              </span>
              <strong className="ml-auto">{item.count}</strong>
            </Pressable>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Scores({ card }: { card: Scorecard }) {
  return (
    <ul className="my-auto space-y-3 text-[13px]">
      {card.metrics.map(({ percent, level }, i) => (
        <li
          key={metricNames[i]}
          className="grid grid-cols-[minmax(130px,1fr)_1fr_60px] items-center gap-2"
        >
          <span>{metricNames[i]}</span>
          {percent === null ? (
            <span className="col-span-2 text-right text-muted-foreground">
              Incomplete
            </span>
          ) : (
            <>
              <ColoredProgressBar
                color={
                  level ? scoreBands[level].color : "var(--ds-chart-neutral)"
                }
                value={percent / 100}
                ariaLabel={metricNames[i] + " score"}
              />
              <strong className="text-right">{number.format(percent)}%</strong>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel summary-card" aria-label={title}>
      <div className="mb-3">
        <Heading size="small" as="h2">
          {title}
        </Heading>
      </div>
      {children}
    </section>
  );
}

export default function Dashboard() {
  const { snapshot, report, filter } = useDashboard();
  const navigate = useNavigate();
  if (!snapshot) return null;
  const { worklogs: logs, kpi, scope } = snapshot;
  const counts = currentStatusCounts(report.tickets);
  const statuses = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({
      name,
      count,
      fill: statusColor(name),
      open: () => {
        filter(name);
        void navigate({ to: "/" });
      },
    }));
  const reasons = report.reasons.map(({ reason, count }) => ({
    name: reason,
    count,
    fill: reasonColors[reason],
    open: () => void navigate({ to: "/pending", search: { reason } }),
  }));
  const pending = report.totals.find((item) => item.status === "Pending");
  const missingHistory = !report.tickets.length && snapshot.excluded.length > 0;
  const known = logs && (logs.entries.length > 0 || !logs.unavailable.length);
  const days = logs ? Object.keys(logs.days).length : 0;
  const score = kpi?.overall ?? kpi?.measured;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 @[720px]:grid-cols-4">
        <Figure
          label="Tickets"
          to="/"
          icon={WorkItemsIcon}
          value={missingHistory ? "—" : report.tickets.length}
          detail={
            missingHistory
              ? "Histories unavailable"
              : (counts.get("Pending") ?? 0) + " currently Pending"
          }
        />
        <Figure
          label={logs?.unavailable.length ? "Known time" : "Your time"}
          to="/worklog"
          icon={ClockIcon}
          value={known ? spent(logs.seconds) : "—"}
          detail={
            known
              ? logs.entries.length +
                (logs.entries.length === 1 ? " entry" : " entries") +
                " · " +
                days +
                (days === 1 ? " day with work" : " days with work")
              : "Worklogs unavailable"
          }
        />
        <Figure
          label="Pending visits"
          to="/pending"
          icon={CommentIcon}
          value={missingHistory ? "—" : report.pendingCount}
          detail={
            missingHistory
              ? "Histories unavailable"
              : duration(pending?.elapsedMs ?? 0, "Auto") +
                " elapsed in Pending"
          }
        />
        <Figure
          label="Sprint KPI"
          to="/kpi"
          icon={ScorecardIcon}
          value={score == null ? "—" : number.format(score)}
          detail={
            !scope.sprint
              ? "Select a sprint"
              : kpi?.needsReview
                ? "Previous draft"
                : kpi?.insufficient
                  ? "Insufficient data"
                  : score == null
                    ? "Inputs needed"
                    : (kpi?.overall == null ? "Measured" : "Assessed") +
                      " / 100 · Preview"
          }
        />
      </div>
      <div className="grid gap-4 @[735px]:grid-cols-[minmax(0,1.2fr)_minmax(350px,1fr)]">
        <Panel title="Your logged hours">
          <LoggedTime logs={logs} />
        </Panel>
        <Panel title="Current ticket status">
          {statuses.length ? (
            <Distribution
              items={statuses}
              total={report.tickets.length}
              noun="tickets"
            />
          ) : (
            <Notice>
              {missingHistory
                ? "No complete histories."
                : "No tickets assigned in this scope."}
            </Notice>
          )}
        </Panel>
        <Panel title="KPI breakdown">
          {kpi ? (
            <Scores card={kpi} />
          ) : (
            <Notice>
              {scope.sprint
                ? "Refresh from Jira to load this sprint’s KPI."
                : "Select a sprint to see KPI scores."}
            </Notice>
          )}
        </Panel>
        <Panel title="Pending reasons">
          {reasons.length ? (
            <Distribution
              items={reasons}
              total={report.pendingCount}
              noun="visits"
            />
          ) : (
            <Notice>
              {missingHistory ? "No complete histories." : "No Pending visits."}
            </Notice>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Full ticket histories · Select a reason to review the evidence.
          </p>
        </Panel>
      </div>
    </div>
  );
}
