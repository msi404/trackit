export const groups = [
  {
    title: "Delivery",
    entries: [
      "Burndown chart",
      "Burnup chart",
      "Scope chart",
      "Velocity chart",
      "Sprint report",
    ],
  },
  {
    title: "Flow",
    entries: [
      "Cumulative flow diagram",
      "Control chart",
      "Created vs. resolved",
      "Aging WIP report",
    ],
  },
  {
    title: "Team",
    entries: ["Workload report"],
  },
] as const;
export type Name = (typeof groups)[number]["entries"][number];
export const options = groups.flatMap((group) =>
  group.entries.map((value) => ({ label: value, value })),
);

export const overviewSearch = (
  search: Record<string, unknown>,
): { report?: Name } => {
  if (search.tab === "insights") return { report: "Sprint report" };
  const report = options.find(({ value }) => value === search.report)?.value;
  return report ? { report } : {};
};
