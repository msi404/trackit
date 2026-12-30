import type { Snapshot, Sprint } from "@/types/workspace";

const states = {
  active: { label: "Active", appearance: "information" },
  closed: { label: "Closed", appearance: "success" },
  future: { label: "Future", appearance: "discovery" },
  unknown: { label: "Unknown", appearance: "neutral" },
} as const;

export function sprintStatus(sprint: Sprint) {
  return states[sprint.details?.state ?? "unknown"];
}

export const scopeOptions = (
  snapshots: Snapshot[],
  project: Snapshot["scope"]["project"],
) => {
  const projects = [
    ...new Map(
      snapshots.map((s) => [s.scope.project.id, s.scope.project]),
    ).values(),
  ];
  const scopes = snapshots.flatMap((s, i) =>
    s.scope.project.id === project.id
      ? [
          {
            value: i,
            label: s.report.name,
            description: s.scope.sprint
              ? sprintStatus(s.scope.sprint).label
              : undefined,
          },
        ]
      : [],
  );
  return {
    scopes,
    projects: projects.map((p) => ({
      value: p.id,
      label: p.name,
      description: p.key,
    })),
  };
};
