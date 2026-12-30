import { expect, it } from "vitest";
import * as service from "@/services/workspace";
import { velocityRows } from "./rows";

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
