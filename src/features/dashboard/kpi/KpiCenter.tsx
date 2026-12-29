import { useState } from "react";
import { Link } from "@tanstack/react-router";
import Button from "@atlaskit/button/default/button";
import EmptyState from "@atlaskit/empty-state";
import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import { Pressable } from "@atlaskit/primitives/compiled";
import { token } from "@atlaskit/tokens";
import SectionMessage from "@atlaskit/section-message";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { PieChart, Pie } from "recharts";
import type { Scorecard } from "@/types/kpi";
import { ScorecardIcon } from "@/lib/icons";
import { useDashboard } from "../context";
import { ColoredProgressBar } from "../ColoredProgressBar";
import { metricNames, scoreBands } from "./metrics";
import { KpiInputs } from "./KpiInputs";
import { PagedList } from "../Pagination";
import { SprintReturns } from "./SprintReturns";
import { SprintSummary } from "../SprintStatus";
import { JiraLink } from "../TicketContext";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const display = (value: number | null) =>
  value === null ? "—" : number.format(value);
const tones = {
  "Below minimum": "danger",
  Minimum: "warning",
  Expected: "information",
  Excellent: "success",
} as const;
function Result({ card, review }: { card: Scorecard; review: () => void }) {
  const { sample, refreshing } = useDashboard();
  const score = card.overall ?? card.measured;
  return (
    <section className="panel flex flex-col items-center gap-3 p-5 text-center">
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <Heading size="small" as="h2">
          Developer KPI
        </Heading>
        <Lozenge appearance="discovery">
          {card.needsReview ? "Previous draft" : "Sprint preview"}
        </Lozenge>
      </div>
      {score !== null ? (
        <div className="relative my-auto">
          <PieChart
            width={162}
            height={162}
            accessibilityLayer={false}
            aria-hidden="true"
          >
            <Pie
              data={[
                { value: score, fill: "var(--ds-chart-brand)" },
                { value: 100 - score, fill: "var(--ds-background-neutral)" },
              ]}
              dataKey="value"
              startAngle={90}
              endAngle={-270}
              stroke="none"
              isAnimationActive={false}
              innerRadius={65}
              outerRadius={76}
            />
          </PieChart>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <strong className="text-3xl tracking-tight">
              {display(score)}
            </strong>
            <span className="text-xs text-muted-foreground">
              {card.overall === null ? "Measured" : "Assessed"} / 100
            </span>
          </div>
        </div>
      ) : (
        <div className="my-auto flex flex-col items-center gap-3 py-4">
          <ScorecardIcon label="" size="medium" />
          <Heading size="medium" as="h3">
            {card.insufficient ? "Insufficient data" : "Inputs needed"}
          </Heading>
          <p className="max-w-64 text-[13px] text-muted-foreground">
            {card.insufficient
              ? "At least five assigned sub-tasks are required for a sprint score."
              : "Complete all five measured components to see your score. Missing inputs stay blank."}
          </p>
        </div>
      )}
      {card.level && (
        <Lozenge appearance={tones[card.level]}>{card.level}</Lozenge>
      )}
      <dl className="w-full space-y-2 border-t pt-3 text-[13px]">
        <div className="flex justify-between">
          <dt>Measured · 90% rescaled</dt>
          <dd className="font-semibold">{display(card.measured)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>With assessment</dt>
          <dd className="font-semibold">{display(card.overall)}</dd>
        </div>
      </dl>
      <Button
        shouldFitContainer
        appearance={sample ? "default" : "primary"}
        isDisabled={refreshing}
        onClick={review}
      >
        {sample
          ? "View sample inputs"
          : card.edited || card.observed?.automatic
            ? "Review inputs"
            : "Enter sprint inputs"}
      </Button>
    </section>
  );
}

function Breakdown({ card }: { card: Scorecard }) {
  const i = card.inputs;
  const details = [
    display(i.done) + " of " + display(i.assigned) + " sub-tasks Done",
    display(i.reviewReturns) +
      " review · " +
      display(i.qaReturns) +
      " QA returns this sprint",
    display(i.teamDone) +
      " of " +
      display(i.teamTotal) +
      " team sub-tasks Done",
    "Bugs " +
      display(i.bugs) +
      " · Findings " +
      display(i.findings) +
      " (½ each)",
    display(i.daysLogged) + " of " + display(i.workingDays) + " working days",
    [i.lead, i.pm, i.reviewer].filter((v) => v !== null).length +
      " of 3 assessor scores",
  ];
  return (
    <section className="panel min-w-0 px-5 py-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <Heading size="small" as="h2">
          Score breakdown
        </Heading>
        <span className="text-xs text-muted-foreground">Points / weight</span>
      </div>
      <ul className="divide-y">
        {card.metrics.map(({ percent, weight, points, level }, index) => {
          const name = metricNames[index];
          const detail = details[index];
          return (
            <li
              className="grid grid-cols-[minmax(0,1fr)_minmax(60px,24%)_80px] items-center gap-3 py-2.5"
              key={name}
            >
              <div>
                <strong>{name}</strong>
                <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
              </div>
              {percent === null ? (
                <span className="text-xs text-muted-foreground">
                  Incomplete
                </span>
              ) : (
                <div className="flex flex-col gap-1">
                  <span className="text-xs">{display(percent)}%</span>
                  <ColoredProgressBar
                    color={
                      level
                        ? scoreBands[level].color
                        : token("color.chart.neutral", "#98a4ba")
                    }
                    value={percent / 100}
                    ariaLabel={name + " score" + (level ? ", " + level : "")}
                  />
                </div>
              )}
              <div className="text-right">
                <strong>{display(points)}</strong>
                <span className="text-muted-foreground"> / {weight}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
        {Object.values(scoreBands).map(({ label, color }) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2 rounded-full"
              style={{ backgroundColor: color }}
            />
            {label}
          </span>
        ))}
      </div>
    </section>
  );
}

function Evidence({
  observed,
}: {
  observed: NonNullable<Scorecard["observed"]>;
}) {
  const { report, open } = useDashboard();
  const auto = observed.automatic;
  const calendar = auto?.calendar;
  const logged = new Set(calendar?.logged);
  const tickets = new Map(report.tickets.map((t) => [t.key, t]));
  const groups = [
    { label: "Sub-tasks", keys: observed.subtasks },
    { label: "Done", keys: observed.done },
    { label: "Bugs", keys: observed.bugs },
    ...(auto?.findings.length
      ? [{ label: "Findings", keys: auto.findings }]
      : []),
    ...(observed.unknown.length
      ? [{ label: "Unknown type", keys: observed.unknown }]
      : []),
  ];
  return (
    <section className="panel p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Heading size="small" as="h2">
          Jira evidence
        </Heading>
        <span className="text-xs text-muted-foreground">
          {report.name} · Select a key for history
        </span>
      </div>
      <Tabs id="kpi-evidence">
        <SegmentedTabList>
          {groups.map((g) => (
            <Tab key={g.label}>
              {g.label} ({g.keys.length})
            </Tab>
          ))}
          {auto?.returns && <Tab>Returns ({auto.returns.length})</Tab>}
          {calendar && <Tab>Worklog days</Tab>}
        </SegmentedTabList>
        {groups.map((g) => (
          <TabPanel key={g.label}>
            <PagedList label={g.label} noun="ticket" items={g.keys}>
              {(keys) => (
                <div className="flex flex-wrap gap-2 pt-3">
                  {g.keys.length === 0 && (
                    <span className="text-[13px] text-muted-foreground">
                      No matching Jira items in this snapshot.
                    </span>
                  )}
                  {keys.map((key) => {
                    const ticket = tickets.get(key);
                    return auto?.untagged.includes(key) ? (
                      <span key={key} className="text-[13px]">
                        <JiraLink issue={key} label={key} /> · No sprint
                      </span>
                    ) : ticket ? (
                      <Button
                        key={key}
                        spacing="compact"
                        title={ticket.title}
                        onClick={() => open(ticket)}
                      >
                        {key}
                      </Button>
                    ) : (
                      <span key={key} className="text-[13px]">
                        {key} · History unavailable
                      </span>
                    );
                  })}
                </div>
              )}
            </PagedList>
          </TabPanel>
        ))}
        {auto?.returns && (
          <TabPanel>
            <SprintReturns evidence={auto} />
          </TabPanel>
        )}
        {calendar && (
          <TabPanel>
            <div className="w-full pt-3">
              <p className="text-[13px] text-muted-foreground">
                Your assigned sprint issues · Sunday to Thursday ·{" "}
                {auto?.timezone} ·{" "}
                <Link to="/worklog" className="report-link">
                  View Worklog
                </Link>
              </p>
              <PagedList items={calendar.days} noun="day" label="Worklog days">
                {(days) => (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {days.map((date) => (
                      <li
                        className="flex min-w-24 flex-col gap-1 rounded-md border p-2 text-[13px]"
                        key={date}
                      >
                        <time dateTime={date}>
                          {new Date(date).toLocaleDateString("en-US", {
                            timeZone: "UTC",
                            month: "short",
                            day: "numeric",
                            weekday: "short",
                          })}
                        </time>
                        {calendar.logged === null ? (
                          <Lozenge>Unknown</Lozenge>
                        ) : logged.has(date) ? (
                          <Lozenge appearance="success">Logged</Lozenge>
                        ) : (
                          <Lozenge appearance="warning">No log</Lozenge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </PagedList>
            </div>
          </TabPanel>
        )}
      </Tabs>
    </section>
  );
}

export default function KpiCenter() {
  const { snapshot, sample, editing, setEditing } = useDashboard();
  const [rules, setRules] = useState(false);
  const card = snapshot?.kpi;
  const auto = card?.observed?.automatic;
  if (!snapshot?.scope.sprint)
    return (
      <EmptyState
        header="Select a sprint to view your KPI"
        description="Use the sprint menu above or add an active sprint. Project-wide tickets span multiple sprints."
      />
    );
  if (!card)
    return (
      <EmptyState
        header="KPI data is unavailable"
        description="Refresh this sprint from Jira to load its inputs."
      />
    );
  return (
    <div className="flex flex-col gap-4">
      <SprintSummary snapshot={snapshot} />
      {card.needsReview && (
        <SectionMessage
          appearance="warning"
          title="This sprint has been refreshed"
        >
          Saved corrections were retained. Review them against the latest Jira
          counts.
        </SectionMessage>
      )}
      {!sample && !auto && (
        <SectionMessage appearance="information">
          Refresh this sprint from Jira to load team totals, returns, findings
          and worklogs.
        </SectionMessage>
      )}
      {auto && auto.gaps.length > 0 && (
        <SectionMessage
          appearance="warning"
          title="Some Jira inputs need review"
        >
          {auto.gaps.map((gap) => (
            <p key={gap}>{gap}</p>
          ))}
        </SectionMessage>
      )}
      {!sample && auto && !!card.observed?.unknown.length && (
        <SectionMessage appearance="information">
          Some issue types are unavailable. Refresh from Jira or enter verified
          counts for this sprint.
        </SectionMessage>
      )}
      <div className="grid gap-4 @[700px]:grid-cols-[minmax(250px,0.8fr)_minmax(420px,1.7fr)]">
        <Result card={card} review={() => setEditing(true)} />
        <Breakdown card={card} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <p>
          {card.edited
            ? "Saved inputs"
            : auto
              ? "Jira counts"
              : "Snapshot counts"}{" "}
          ·{" "}
          {snapshot.scope.sprint.details?.state === "closed"
            ? "Provisional until review of at least 3 completed sprints and 20 sub-tasks."
            : "Provisional until sprint close and review of at least 3 completed sprints and 20 sub-tasks."}
        </p>
        <Pressable
          data-link="source"
          aria-expanded={rules}
          onClick={() => setRules(!rules)}
        >
          {rules ? "Hide calculation" : "How it’s calculated"}
        </Pressable>
      </div>
      {rules && (
        <section className="panel space-y-2 p-5 text-[13px]">
          <Heading as="h2" size="small">
            Developer sprint rules · December 2026 draft
          </Heading>
          <p>
            Achievement and team success use Done divided by assigned sub-tasks.
            Review cancellations and QA rejections before recording the counts
            at sprint close.
          </p>
          <p>
            Quality = sub-tasks ÷ (sub-tasks + code review returns + QA
            returns). The Returns tab opens on the selected sprint. Earlier and
            later transitions on those sub-tasks are available separately. QA
            returns with an explicit environment reason are excluded
            automatically.
          </p>
          <p>
            Bug score = 100 minus the percentage of bugs per sub-task, floored
            at zero. Assigned bugs without a sprint count by creation date.
            Review and security findings marked by issue type or label count as
            half a bug. Check other naming conventions manually.
          </p>
          <p>
            Daily worklog uses logged working days divided by working days,
            Sunday through Thursday, through today for an active sprint. Team
            totals use visible sprint sub-tasks. Assessment averages the tech
            lead, project manager and code reviewer scores.
          </p>
          <p>
            Each percentage earns its share of the weight shown above. Measured
            points are divided by 0.90. The assessed score adds the manual
            points to the original measured points. Calculation uses unrounded
            values.
          </p>
        </section>
      )}
      {card.observed && <Evidence observed={card.observed} />}
      {editing && (
        <KpiInputs
          snapshot={snapshot}
          card={card}
          close={() => setEditing(false)}
        />
      )}
    </div>
  );
}
