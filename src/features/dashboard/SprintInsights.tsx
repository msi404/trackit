import { useState } from "react";
import ModalDialog, {
  ModalHeader,
  ModalTitle,
  ModalBody,
} from "@atlaskit/modal-dialog";
import { Pressable } from "@atlaskit/primitives/compiled";
import Button from "@atlaskit/button/default/button";
import Badge from "@atlaskit/badge";
import Lozenge from "@atlaskit/lozenge";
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
import { ChevronDownIcon, ChevronRightIcon, SprintIcon } from "@/lib/icons";
import type { WorkspaceController } from "@/features/onboarding/useWorkspace";
import type { Insights } from "@/types/workspace";
import { useDashboard } from "./context";
import { DisplayMenu } from "./DisplayMenu";
import { SprintStatus, sprintStatus } from "./SprintStatus";
import { dateLabel, statusColor } from "./format";
import "./insights.css";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});
const blue = statusColor("In development");
const grey = statusColor("To Do");

function Burndown({ data, unit }: { data: Insights; unit: string }) {
  const [expanded, setExpanded] = useState(true);
  const remaining = number.format(data.total - data.done);
  return (
    <section className="insight-card">
      <Button
        appearance="subtle"
        spacing="compact"
        iconBefore={expanded ? ChevronDownIcon : ChevronRightIcon}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        Sprint burndown
      </Button>
      {expanded &&
        (data.burndown.length ? (
          <>
            <p className="mt-1 mb-3 text-[13px] text-muted-foreground">
              {number.format(data.done)} {unit} done, {remaining} to go
            </p>
            <div
              className="h-[178px] text-xs"
              role="img"
              aria-label={`Remaining work through ${dateLabel(data.through)}, ${remaining} ${unit}`}
            >
              <ResponsiveContainer
                width="100%"
                height="100%"
                initialDimension={{ width: 430, height: 178 }}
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
                    tickFormatter={(value) => value + "%"}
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
            <p className="mt-3 text-xs text-muted-foreground">
              Based on current sprint membership and{" "}
              {data.points ? "current estimates" : "ticket counts"}. Work enters
              at creation. Reopened tickets add work back. The guideline ends on
              the planned end date.
            </p>
          </>
        ) : (
          <p className="mt-2 text-[13px] text-muted-foreground">
            Burndown needs a started sprint with valid dates and a recorded
            close time for closed sprints.
          </p>
        ))}
    </section>
  );
}

function Progress({ data, unit }: { data: Insights; unit: string }) {
  const [expanded, setExpanded] = useState(false);
  const percent = data.percent ?? 0;
  return (
    <section className="insight-card">
      <Button
        appearance="subtle"
        spacing="compact"
        iconBefore={expanded ? ChevronDownIcon : ChevronRightIcon}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        Sprint progress
      </Button>
      <div className="mt-2 flex items-center gap-3">
        <div className="flex-1">
          <ProgressBar
            value={percent / 100}
            appearance="success"
            ariaLabel={"Completed " + unit}
          />
        </div>
        <strong className="text-[13px] tabular-nums">
          {number.format(percent)}% done
        </strong>
      </div>
      {expanded && (
        <div className="mt-3 text-[13px]">
          <p>
            {data.doneCount} of {data.count} tickets done
            {data.points &&
              ` · ${number.format(data.done)} of ${number.format(data.total)} points`}
          </p>
          <p className="mt-1 text-muted-foreground">
            {data.points
              ? "Progress uses Jira story points."
              : "Using ticket counts because story points are missing, ambiguous or all zero."}
          </p>
        </div>
      )}
    </section>
  );
}

export default function SprintInsights({
  controller: c,
}: {
  controller: WorkspaceController;
}) {
  const { snapshot, report, open } = useDashboard();
  const sprint = snapshot?.scope.sprint;
  if (!snapshot || !sprint || !c.data) return null;
  const data = snapshot.insights;
  const unit = data?.points ? "points" : "tickets";
  const close = () => c.setInsightsOpen(false);
  const past = sprint.details?.state === "closed";
  const options = c.data.snapshots.flatMap(({ scope }, index) =>
    scope.project.id === snapshot.scope.project.id && scope.sprint
      ? [
          {
            value: index,
            label: scope.sprint.name,
            description: sprintStatus(scope.sprint).label,
          },
        ]
      : [],
  );
  return (
    <ModalDialog
      testId="sprint-insights"
      width={528}
      onClose={close}
      shouldReturnFocus
    >
      <ModalHeader hasCloseButton closeButtonLabel="Close sprint insights">
        <ModalTitle>Sprint insights</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <div className="pb-6">
          <p className="text-[13px] text-muted-foreground">
            Your assigned work in {snapshot.scope.project.name} ·{" "}
            {dateLabel(data?.through ?? report.asOf)}
          </p>
          <div className="mt-2 mb-5 flex items-center gap-2">
            <strong className="text-[13px]">Sprint</strong>
            <DisplayMenu
              label="Insights sprint"
              icon={SprintIcon}
              value={c.selected}
              options={options}
              onChange={c.select}
              disabled={!!c.activity || c.editing}
            />
            <SprintStatus sprint={sprint} />
          </div>
          <div className="flex flex-col gap-3">
            {snapshot.excluded.length > 0 && (
              <p className="text-[13px] text-muted-foreground">
                Incomplete histories excluded · {snapshot.excluded.join(", ")}
              </p>
            )}
            {!data ? (
              <p>
                Insights unavailable in this snapshot. Refresh from Jira to
                update it.
              </p>
            ) : data.count === 0 ? (
              <p>No assigned tickets with complete history for this sprint.</p>
            ) : (
              <>
                <section className="insight-card">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    Work items for attention{" "}
                    <Badge>{data.attention.length}</Badge>
                  </h3>
                  {data.attention.length === 0 ? (
                    <p className="mt-2 text-[13px] text-muted-foreground">
                      No work items need attention in the available data.
                    </p>
                  ) : (
                    <div className="insight-items mt-2">
                      {data.attention.map((item) => {
                        const ticket = report.tickets.find(
                          (t) => t.key === item.key,
                        );
                        if (!ticket) return null;
                        return (
                          <Pressable
                            key={item.key}
                            onClick={() => {
                              close();
                              open(ticket);
                            }}
                            title={ticket.title}
                          >
                            <span className="flex items-center gap-2">
                              <strong className="mr-auto text-link">
                                {item.key}
                              </strong>
                              {item.reasons.map((reason) => (
                                <Lozenge
                                  key={reason}
                                  appearance={
                                    reason === "Blocked" ? "danger" : "warning"
                                  }
                                >
                                  {reason}
                                </Lozenge>
                              ))}
                            </span>
                            <bdi className="block truncate">{ticket.title}</bdi>
                          </Pressable>
                        );
                      })}
                    </div>
                  )}
                  {(data.flagsMissing || past) && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {past
                        ? "Historical flags unavailable."
                        : "Jira flag data is incomplete."}
                    </p>
                  )}
                </section>
                <Progress data={data} unit={unit} />
                <Burndown data={data} unit={unit} />
              </>
            )}
          </div>
        </div>
      </ModalBody>
    </ModalDialog>
  );
}
