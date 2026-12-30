import { token } from "@atlaskit/tokens";
import type { Scorecard } from "@/types/kpi";
import type { Ticket } from "@/types/workspace";

export const metricNames = [
  "Sprint achievement",
  "Quality",
  "Team sprint success",
  "Bug score",
  "Daily worklog",
  "Manual assessment",
] as const;

export const scoreBands = {
  "Below minimum": {
    label: "Below 70",
    color: token("color.chart.danger", "#e46261"),
  },
  Minimum: {
    label: "Minimum 70",
    color: token("color.chart.warning", "#f3a638"),
  },
  Expected: {
    label: "Expected 85",
    color: token("color.chart.teal.bold", "#20baa4"),
  },
  Excellent: {
    label: "Excellent 95",
    color: token("color.chart.success", "#3d9768"),
  },
};

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const display = (value: number | null) =>
  value === null ? "—" : number.format(value);

export const metricDetails = (i: Scorecard["inputs"]) => [
  `${display(i.done)} of ${display(i.assigned)} sub-tasks Done`,
  `${display(i.reviewReturns)} review · ${display(i.qaReturns)} QA returns this sprint`,
  `${display(i.teamDone)} of ${display(i.teamTotal)} team sub-tasks Done`,
  `Bugs ${display(i.bugs)} · Findings ${display(i.findings)} (½ each)`,
  `${display(i.daysLogged)} of ${display(i.workingDays)} working days`,
  `${[i.lead, i.pm, i.reviewer].filter((v) => v !== null).length} of 3 assessor scores`,
];

export const metricEvidence = (
  observed: NonNullable<Scorecard["observed"]>,
  items: Ticket[],
) => {
  const auto = observed.automatic;
  const calendar = auto?.calendar;
  const logged = new Set(calendar?.logged);
  const tickets = new Map(items.map((t) => [t.key, t]));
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
  return { auto, calendar, logged, tickets, groups };
};
