import { token } from "@atlaskit/tokens";
import { duration } from "../format";

export function spent(seconds: number) {
  const rest = seconds % 60;
  if (!rest) return duration(seconds * 1000, "Hours");
  return (
    (seconds >= 60 ? duration(seconds * 1000, "Hours") + " " : "") + rest + "s"
  );
}

export function progressColor(ratio: number) {
  if (ratio > 1) return token("color.chart.danger", "#e46261");
  if (ratio === 1) return token("color.chart.success", "#3d9768");
  if (ratio >= 0.8) return token("color.chart.warning", "#f3a638");
  if (ratio >= 0.5) return token("color.chart.teal.bold", "#20baa4");
  return token("color.chart.blue.bold", "#668bd4");
}
