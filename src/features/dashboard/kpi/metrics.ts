import { token } from "@atlaskit/tokens";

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
