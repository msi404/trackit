import { expect, it } from "vitest";
import { statusSeries } from "./chart";

it("preserves original visit indices for repeated statuses after hiding zero durations", () => {
  const series = statusSeries([
    { status: "Pending", elapsedMs: 500 },
    { status: "In QA", elapsedMs: 0 },
    { status: "Pending", elapsedMs: 200 },
  ]);
  expect(series.segments.map((segment) => segment.index)).toEqual([0, 2]);
  expect(series.total).toBe(700);
  expect(series.data).toEqual([{ s0: 500, s1: 200 }]);
  expect(Object.values(series.config).map((item) => item.label)).toEqual([
    "Pending",
    "Pending",
  ]);
});

it("returns no chart segments when no elapsed time was recorded", () => {
  const series = statusSeries([{ status: "Done", elapsedMs: 0 }]);
  expect(series.segments).toEqual([]);
  expect(series.total).toBe(0);
});
