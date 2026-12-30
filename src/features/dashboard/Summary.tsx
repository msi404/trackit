import Heading from "@atlaskit/heading";
import { MetricText, Pressable } from "@atlaskit/primitives/compiled";
import { Link } from "@tanstack/react-router";
import { Pie, PieChart } from "recharts";
import { EmptyView } from "@/components/EmptyView";
import { ChartContainer } from "@/components/ui/chart";
import { ArrowRightIcon } from "@/lib/icons";
import type { Report } from "@/types/workspace";
import { type ChartFilters, share, useHighlight } from "./chart";
import { Duration } from "./Duration";
import { reasonColors } from "./format";
import { TimeBreakdown } from "./Status";

export const Summary = ({
  report,
  filters,
  onChange,
}: {
  report: Report;
  filters: ChartFilters;
  onChange: (filters: ChartFilters) => void;
}) => {
  const highlight = useHighlight(filters.reason, (reason) =>
    onChange({ ...filters, reason }),
  );
  const data = report.reasons.map((entry) => ({
    ...entry,
    fill: reasonColors[entry.reason],
    fillOpacity:
      !highlight.active || highlight.active === entry.reason ? 1 : 0.28,
    cursor: "pointer",
  }));
  const current = data.find((item) => item.reason === highlight.active);
  return (
    <div className="summary-grid">
      <section className="panel summary-card">
        <div className="flex items-center justify-between gap-2">
          <Heading size="small" as="h2">
            Time in status
          </Heading>
          <span className="text-xs text-muted-foreground">
            Since ticket creation
          </span>
        </div>
        <div className="my-3 flex items-baseline gap-2">
          <MetricText size="large">
            <Duration ms={report.totalMs} />
          </MetricText>
          <span className="text-sm text-muted-foreground">
            across {report.tickets.length}{" "}
            {report.tickets.length === 1 ? "ticket" : "tickets"}
          </span>
        </div>
        <TimeBreakdown
          totals={report.totals}
          totalMs={report.totalMs}
          selected={filters.status}
          select={(status) => onChange({ ...filters, status })}
        />
      </section>
      <section className="panel summary-card">
        <div className="flex items-center justify-between gap-2">
          <Heading size="small" as="h2">
            Pending reasons
          </Heading>
          <Link to="/pending" className="report-link">
            Review <ArrowRightIcon label="" size="small" />
          </Link>
        </div>
        {data.length === 0 ? (
          <EmptyView compact kind="comments" header="No Pending transitions" />
        ) : (
          <>
            <div className="mt-2 flex flex-1 items-center justify-around gap-4">
              <div className="relative shrink-0">
                <ChartContainer
                  className="size-[130px] aspect-square"
                  aria-hidden="true"
                  config={{ count: { label: "Transitions" } }}
                  initialDimension={{ width: 130, height: 130 }}
                >
                  <PieChart accessibilityLayer={false}>
                    <Pie
                      data={data}
                      dataKey="count"
                      nameKey="reason"
                      innerRadius={47}
                      outerRadius={62}
                      startAngle={90}
                      endAngle={-270}
                      paddingAngle={3}
                      cornerRadius={3}
                      stroke="none"
                      isAnimationActive={false}
                      onMouseEnter={(_, index) =>
                        highlight.setPreview(data[index].reason)
                      }
                      onMouseLeave={highlight.clear}
                      onClick={(_, index) =>
                        highlight.toggle(data[index].reason)
                      }
                    />
                  </PieChart>
                </ChartContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <MetricText size="medium">
                    {current?.count ?? report.pendingCount}
                  </MetricText>
                  <span className="text-xs text-muted-foreground">
                    {current
                      ? share(current.count, report.pendingCount)
                      : report.pendingCount === 1
                        ? "transition"
                        : "transitions"}
                  </span>
                </div>
              </div>
              <ul className="chart-legend reason-legend flex-1">
                {data.map(({ reason, count, fill }) => (
                  <li key={reason}>
                    <Pressable
                      {...highlight.handlers(reason)}
                      aria-label={
                        reason +
                        " · " +
                        count +
                        (count === 1 ? " transition" : " transitions")
                      }
                    >
                      <span
                        className="chart-key"
                        style={{ background: fill }}
                      />
                      {reason}
                      <b className="ml-auto font-semibold">{count}</b>
                    </Pressable>
                  </li>
                ))}
              </ul>
            </div>
            <div
              className="mt-3 text-xs text-muted-foreground"
              aria-live="polite"
            >
              {current ? (
                <>
                  <b className="font-semibold text-foreground">
                    {current.reason}
                  </b>{" "}
                  · {current.count} of {report.pendingCount}{" "}
                  {report.pendingCount === 1 ? "transition" : "transitions"}
                </>
              ) : (
                "Select a reason to see matching tickets."
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
