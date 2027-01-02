import { expect, it } from "vitest";
import * as service from "@/services/workspace";
import { scopePoints, velocityRows } from "./rows";

it("preserves the first step from zero and all totals when focusing on additions", async () => {
  const { snapshots } = await service.loadWorkspace();
  const series = snapshots[0].reports!.scopeChart!.series;
  const points = scopePoints(series, false);
  expect(points[0].at).toBeGreaterThan(series[0].at);
  expect(points[0].at).toBeLessThan(points[1].at);
  expect(points[0].total).toBe(0);
  expect(points.slice(1)).toEqual(series.slice(1));
  expect(scopePoints(series, true)).toEqual(series);
});

it("orders velocity by cutoff, separates missing estimates and excludes other projects", async () => {
  const { snapshots } = await service.loadWorkspace();
  const [a, b] = snapshots;
  const elsewhere = {
    ...a,
    scope: { ...a.scope, project: { ...a.scope.project, id: "2" } },
  };
  const data = velocityRows([a, b, elsewhere], a.scope.project.id);
  expect(data.rows.map((r) => r.label)).toEqual([
    b.report.name,
    `${a.report.name} (active)`,
  ]);
  expect(data.rows[1]).toMatchObject({
    estimatedPoints: 9,
    completedPoints: 4,
  });
  const unknown = velocityRows(
    [{ ...a, reports: undefined }],
    a.scope.project.id,
  );
  expect(unknown.missing).toEqual([a.report.name]);
  expect(unknown.rows).toHaveLength(0);
});
