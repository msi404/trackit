import { z } from "zod";

const count = z.int().nonnegative();
export const reportsSchema = z.object({
  datedSprint: z.boolean(),
  through: z.iso.datetime({ offset: true }),
  scopeChart: z
    .object({
      series: z
        .array(
          z.object({
            at: z.int(),
            tasks: count,
            stories: count,
            subtasks: count,
            total: count,
          }),
        )
        .min(1),
      additions: z.array(
        z.object({
          key: z.string(),
          at: z.iso.datetime({ offset: true }),
          inferred: z.boolean(),
          earliest: z.boolean().optional(),
        }),
      ),
      unknown: count,
    })
    .nullish(),
  stages: z.array(z.string()),
  series: z
    .array(
      z.object({
        at: z.int(),
        stages: z.array(count),
        scope: count,
        remaining: count,
        done: count,
        created: count,
        resolved: count,
      }),
    )
    .min(1),
  cycles: z.array(z.object({ key: z.string(), at: z.int(), cycleMs: count })),
  missingCycleStarts: count,
  meanMs: z.number().nonnegative().nullable(),
  deviationMs: z.number().nonnegative().nullable(),
  velocity: z
    .object({
      estimatedPoints: z.number().nonnegative(),
      completedPoints: z.number().nonnegative().nullable(),
      estimatedStories: count,
      unestimatedStories: count,
    })
    .nullable(),
  aging: z.array(
    z.object({
      key: z.string(),
      visitIndex: count,
      ageMs: count,
      inStatusMs: count,
      risk: z.enum(["Low", "Medium", "High"]).nullable(),
    }),
  ),
  wipThresholds: z.array(
    z.object({
      status: z.string(),
      healthyDays: count,
      warningDays: count,
    }),
  ),
});
export type Reports = z.infer<typeof reportsSchema>;
