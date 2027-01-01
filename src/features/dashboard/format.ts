import { token } from "@atlaskit/tokens";
import type { Reason, Status } from "@/types/workspace";

const colors: Record<Status, string> = {
  "In development": token("color.chart.brand", "#5375ec"),
  "Code review": token("color.chart.purple.bolder", "#9166dc"),
  "Ready for QA": token("color.chart.categorical.7", "#47b7d5"),
  "In QA": token("color.chart.green.bold", "#12af94"),
  Pending: token("color.chart.warning", "#f3a638"),
  Done: token("color.chart.success", "#3d9768"),
  Closed: token("color.chart.success", "#3d9768"),
  "To Do": token("color.chart.neutral", "#9aaac0"),
  "Ready for development": token("color.chart.teal.bolder", "#6b91b6"),
  "Progress review": token("color.chart.discovery", "#bc6dcc"),
  "In Progress": token("color.chart.blue.bold", "#668bd4"),
  Blocked: token("color.chart.danger", "#e46261"),
};
export const statusColor = (name: Status) =>
  Object.hasOwn(colors, name)
    ? colors[name]
    : token("color.chart.gray.bolder", "#77839a");
export const reasonColors: Record<Reason, string> = {
  Bug: token("color.chart.danger", "#ed7772"),
  Clarification: token("color.chart.brand", "#5375ec"),
  "Business question": token("color.chart.teal.bold", "#20baa4"),
  "Dependency blocker": token("color.chart.purple.bolder", "#9166dc"),
  "Test environment": token("color.chart.green.bold", "#57b16b"),
  "Missing access": token("color.chart.magenta.bold", "#da68ad"),
  "Missing test data": token("color.chart.yellow.bold", "#ddbc37"),
  "Deployment delay": token("color.chart.orange.bolder", "#e47c38"),
  "Accidental move": token("color.chart.blue.boldest", "#184ca0"),
  Uncategorized: token("color.chart.neutral", "#98a4ba"),
};

export const timeUnits = [
  "Auto",
  "Precise",
  "Hours",
  "Days",
  "Weeks",
  "Months",
] as const;
export type TimeUnit = (typeof timeUnits)[number];

const day = 24 * 60 * 60 * 1000;
const scales = {
  Days: { size: day, suffix: "d" },
  Weeks: { size: 7 * day, suffix: "wk" },
  Months: { size: 30 * day, suffix: "mo" },
};
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const preciseList = new Intl.ListFormat("en-US");

export function duration(ms: number, unit: TimeUnit) {
  if (unit === "Auto") {
    unit =
      ms >= scales.Months.size
        ? "Months"
        : ms >= scales.Weeks.size
          ? "Weeks"
          : ms >= day
            ? "Days"
            : "Hours";
  }
  if (unit !== "Hours" && unit !== "Precise") {
    const { size, suffix } = scales[unit];
    const value = ms / size;
    return (
      (value > 0 && value < 0.01 ? "<0.01" : decimal.format(value)) + suffix
    );
  }
  if (ms > 0 && ms < 60_000) return "<1m";
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = unit === "Precise" ? Math.floor(hours / 24) : 0;
  const h = hours - days * 24;
  const m = minutes % 60;
  const parts = [];
  if (days) parts.push(`${decimal.format(days)}d`);
  if (h) parts.push(`${decimal.format(h)}h`);
  if (m || !minutes) parts.push(`${m}m`);
  return unit === "Precise" ? preciseList.format(parts) : parts.join(" ");
}

const dateOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};
const dateTime = new Intl.DateTimeFormat("en-US", dateOptions);
export const dateLabel = (iso: string) => dateTime.format(new Date(iso));

const activityTime = new Intl.DateTimeFormat("en-US", {
  ...dateOptions,
  second: "2-digit",
});
export const activityDateLabel = (iso: string) =>
  activityTime.format(new Date(iso));
