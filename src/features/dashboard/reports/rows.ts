import type { SprintEvidence } from "@/types/kpi";
import type { Reports } from "@/types/reports";
import type { Snapshot } from "@/types/workspace";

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
