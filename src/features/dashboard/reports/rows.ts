import type { SprintEvidence } from "@/types/kpi";
import type { Reports } from "@/types/reports";
import type { Snapshot } from "@/types/workspace";

// Keep a short stretch of the zero baseline visible before the first step.
export const scopePoints = (
  series: NonNullable<Reports["scopeChart"]>["series"],
  full: boolean,
) => {
  if (full || series.length < 3) return series;
  const first = series[1].at;
  const lead = Math.ceil((series[series.length - 1].at - first) / 10);
  const at = Math.max(series[0].at, first - lead);
  return [{ ...series[0], at }, ...series.slice(1)];
};

export const velocityRows = (snapshots: Snapshot[], project: string) => {
  const rows: (NonNullable<Reports["velocity"]> & {
    label: string;
    at: number;
    sprintId: number;
  })[] = [];
  const missing: string[] = [];
  for (const { scope, reports } of snapshots) {
    const sprint = scope.sprint;
    if (
      scope.project.id !== project ||
      !sprint ||
      sprint.details?.state === "future"
    )
      continue;
    if (!reports?.velocity || reports.velocity.estimatedStories === 0) {
      missing.push(sprint.name);
      continue;
    }
    const label =
      sprint.details?.state === "active"
        ? `${sprint.name} (active)`
        : sprint.name;
    rows.push({
      label,
      sprintId: sprint.id,
      ...reports.velocity,
      at: Date.parse(reports.through),
    });
  }
  return { rows: rows.sort((a, b) => a.at - b.at), missing };
};

export const workloadRows = (
  workload: NonNullable<SprintEvidence["workload"]>,
) =>
  [
    { label: "You", ...workload.mine },
    ...workload.peers.map((counts, i) => ({
      label: `Member ${i + 1}`,
      ...counts,
    })),
    { label: "Unassigned", ...workload.unassigned },
    { label: "Unknown", ...workload.unknown },
  ].filter((row) => row.total > 0);
