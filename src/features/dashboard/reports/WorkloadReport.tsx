import Button from "@atlaskit/button/default/button";
import { DynamicTableStateless } from "@atlaskit/dynamic-table";
import { Label } from "@atlaskit/form";
import Heading from "@atlaskit/heading";
import Textfield from "@atlaskit/textfield";
import { useState } from "react";
import { EmptyView } from "@/components/EmptyView";
import { saveCapacity } from "@/services/workspace";
import type { SprintEvidence } from "@/types/kpi";
import type { Snapshot } from "@/types/workspace";
import { useDashboard } from "../context";
import { useSaveScorecard } from "../kpi/useSaveScorecard";
import { PagedList } from "../Pagination";
import { UtilizationChart } from "./Charts";
import { Indicator } from "./Indicator";
import { workloadRows } from "./rows";

const tones = {
  Under: "warning",
  Balanced: "success",
  Over: "danger",
} as const;
const hours = (value: number) => `${Number(value.toFixed(2))}h`;

const Capacity = ({
  snapshot,
  workload,
}: {
  snapshot: Snapshot;
  workload: NonNullable<SprintEvidence["workload"]>;
}) => {
  const {
    plan,
    overridden,
    mine: { capacityHours: value },
  } = workload;
  const { refreshing, sample } = useDashboard();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSaveScorecard(
    snapshot,
    (hours: number | null) =>
      saveCapacity(
        snapshot.scope,
        snapshot.revision ?? snapshot.report.asOf,
        hours,
      ),
    () => setDraft(null),
  );
  if (value === null) return null;
  const changed = !!draft && Number(draft) !== value && Number(draft) > 0;
  return (
    <div className="flex flex-col gap-1">
      {sample ? (
        <span>{hours(value)} per developer</span>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!refreshing && !save.isPending && changed)
              save.mutate(Number(draft));
          }}
        >
          <Label htmlFor="capacity">Hours per developer</Label>
          <div className="w-20">
            <Textfield
              id="capacity"
              type="number"
              min={0.01}
              step="0.01"
              isRequired
              value={draft ?? String(value)}
              isDisabled={save.isPending}
              onChange={(event) => setDraft(event.currentTarget.value)}
            />
          </div>
          <Button
            type="submit"
            isLoading={save.isPending}
            isDisabled={refreshing || !changed}
          >
            Save capacity
          </Button>
          {overridden && (
            <Button
              type="button"
              appearance="subtle"
              isDisabled={refreshing || save.isPending}
              onClick={() => save.mutate(null)}
            >
              {plan ? "Use sprint capacity" : "Use default"}
            </Button>
          )}
          {save.isError && (
            <span role="alert">
              Could not save capacity. Refresh the sprint and try again.
            </span>
          )}
          {save.isSuccess && draft === null && <span role="status">Saved</span>}
        </form>
      )}
      <p className="text-xs text-muted-foreground">
        {overridden && "Manual override · "}
        {plan
          ? `Planned sprint · ${plan.workdays} workday${plan.workdays === 1 ? "" : "s"} × ${hours(plan.hoursPerDay)} = ${hours(plan.hours)} · Sun–Thu`
          : overridden
            ? "Sprint dates or Jira time zone unavailable"
            : "Default capacity · Sprint dates or Jira time zone unavailable"}
      </p>
    </div>
  );
};

export const WorkloadReport = ({ snapshot }: { snapshot: Snapshot }) => {
  const workload = snapshot.kpi?.observed?.automatic?.workload;
  const sprint = snapshot.scope.sprint;
  if (!workload || !sprint)
    return (
      <EmptyView
        kind="tickets"
        header={
          sprint
            ? "Team workload unavailable"
            : "Select a sprint to see workload"
        }
        description={
          sprint
            ? "Refresh from Jira to load team sub-task counts and estimates."
            : "Choose a saved sprint from the Sprint menu to see how sub-tasks are distributed."
        }
      />
    );
  const rows = workloadRows(workload);
  if (!rows.length)
    return (
      <EmptyView
        kind="tickets"
        header="No visible sub-tasks"
        description="This project and sprint have no visible sub-tasks to compare."
      />
    );
  const chart = rows.flatMap((row) =>
    row.utilization
      ? [{ label: row.label, percent: row.utilization.percent }]
      : [],
  );
  const partial = rows.some((row) => row.estimatedCount < row.total);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">
          {snapshot.scope.project.name} · {sprint.name} · Sub-tasks
        </span>
        <Capacity
          key={`${snapshot.scope.project.id}-${sprint.id}`}
          snapshot={snapshot}
          workload={workload}
        />
      </div>
      <PagedList items={rows} noun="row" label="Team workload">
        {(page) => (
          <DynamicTableStateless
            label="Team workload"
            head={{
              cells: [
                { content: "Developer" },
                { content: "Tickets" },
                { content: "Estimated hours" },
                { content: "Capacity" },
                { content: "Utilization" },
              ],
            }}
            rows={page.map((row) => ({
              key: row.label,
              cells: [
                { content: <strong>{row.label}</strong> },
                {
                  content: (
                    <span className="tabular-nums">
                      {row.total}{" "}
                      <span className="text-xs text-muted-foreground">
                        ({row.done} done)
                      </span>
                    </span>
                  ),
                },
                {
                  content:
                    row.estimatedCount === row.total ? (
                      hours(row.estimatedSeconds / 3600)
                    ) : (
                      <span>
                        {row.estimatedCount > 0 &&
                          `${hours(row.estimatedSeconds / 3600)} · `}
                        {row.total - row.estimatedCount} missing
                      </span>
                    ),
                },
                {
                  content:
                    row.capacityHours != null ? hours(row.capacityHours) : "—",
                },
                {
                  content: row.utilization ? (
                    <Indicator tone={tones[row.utilization.band]}>
                      {row.utilization.percent.toFixed(1)}%
                    </Indicator>
                  ) : (
                    "—"
                  ),
                },
              ],
            }))}
          />
        )}
      </PagedList>
      {partial && (
        <p className="text-xs text-muted-foreground">
          Rows with missing estimates show only known hours and have no
          utilization percentage. Refresh older snapshots to load Jira
          estimates.
        </p>
      )}
      {chart.length ? (
        <>
          <Heading as="h3" size="small">
            Team workload utilization
          </Heading>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <Indicator tone="warning">Below 70%</Indicator>
            <Indicator tone="success">70–100%</Indicator>
            <Indicator tone="danger">Over 100%</Indicator>
          </div>
          <UtilizationChart rows={chart} />
        </>
      ) : (
        <EmptyView
          compact
          kind="time"
          header="No utilization data yet"
          description={
            workload.mine.capacityHours === 0
              ? "The planned sprint has no workdays. Set a positive capacity to calculate utilization."
              : "Utilization requires an assignee and an original time estimate for each of their sub-tasks."
          }
        />
      )}
      <p className="text-xs text-muted-foreground">
        Utilization is the sum of assigned original estimates divided by
        available capacity, expressed as a percentage. Completed sub-tasks are
        included. Anonymous member numbers apply only to this snapshot.
      </p>
    </>
  );
};
