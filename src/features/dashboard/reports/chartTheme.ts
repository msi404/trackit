import { token } from "@atlaskit/tokens";
import type { RechartsTheme } from "recharts";

const subtle = token("color.text.subtle");
const border = token("color.border");

export const chartTheme: RechartsTheme = {
  graphicalItems: [
    token("color.chart.categorical.1"),
    token("color.chart.categorical.2"),
    token("color.chart.categorical.3"),
    token("color.chart.categorical.4"),
  ].map((color) => ({ stroke: color, fill: color })),
  typography: { fontSize: 12, color: subtle },
  axis: { stroke: token("color.border.bold") },
  grid: { stroke: border, fill: "none" },
  cursor: {
    stroke: token("color.border.bold"),
    fill: token("color.background.neutral"),
  },
  legend: {
    position: "top",
    wrapperStyle: { width: "100%", paddingBottom: 14 },
    labelStyle: { color: subtle, fontWeight: 600 },
  },
  tooltip: {
    contentStyle: {
      backgroundColor: token("elevation.surface.overlay"),
      color: token("color.text"),
      border: `1px solid ${border}`,
      borderRadius: token("radius.small"),
      boxShadow: token("elevation.shadow.overlay"),
      padding: "10px 14px",
      maxWidth: 320,
      overflowWrap: "anywhere",
    },
    labelStyle: { color: token("color.text"), fontSize: 12, marginBottom: 4 },
    itemStyle: {
      display: "flex",
      alignItems: "center",
      fontSize: 14,
      gap: 8,
      paddingBlock: 2,
    },
  },
};

export const axis = {
  tick: { fill: subtle, fontSize: 12 },
  tickSize: 5,
  tickMargin: 4,
};

export const legend = { align: "left", iconSize: 12 } as const;
export const tooltip = { separator: "", isAnimationActive: false } as const;
