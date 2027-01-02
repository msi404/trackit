import { z } from "zod";

const count = z.number().int().nonnegative().nullable();
const percent = z.number().min(0).max(100).nullable();
const level = z
  .enum(["Below minimum", "Minimum", "Expected", "Excellent"])
  .nullable();
const keys = z.array(z.string());
const inputs = z.object({
  assigned: count,
  done: count,
  reviewReturns: count,
  qaReturns: count,
  teamDone: count,
  teamTotal: count,
  bugs: count,
  findings: count,
  daysLogged: count,
  workingDays: count,
  lead: percent,
  pm: percent,
  reviewer: percent,
});
const returnEvents = z.array(
  z.object({
    key: z.string(),
    at: z.iso.datetime(),
    from: z.string(),
    to: z.string(),
    kind: z.enum(["Review", "Qa", "Environment", "ToDo"]),
    source: z
      .object({ id: z.string().min(1), visitIndex: z.int().positive() })
      .optional(),
    excluded: z.boolean().optional(),
  }),
);
const load = z.object({
  total: z.int().nonnegative(),
  done: z.int().nonnegative(),
  estimatedCount: z.int().nonnegative(),
  estimatedSeconds: z.int().nonnegative(),
  capacityHours: z.number().positive().nullable(),
  utilization: z
    .object({
      percent: z.number().nonnegative(),
      band: z.enum(["Under", "Balanced", "Over"]),
    })
    .nullable(),
});
const automatic = z.object({
  workload: z
    .object({
      mine: load,
      peers: z.array(load),
      unknown: load,
      unassigned: load,
      plan: z
        .object({
          workdays: z.int().nonnegative(),
          hoursPerDay: z.number().positive(),
          hours: z.number().nonnegative(),
        })
        .nullable(),
      overridden: z.boolean(),
    })
    .optional(),
  start: z.iso.datetime().nullable(),
  through: z.iso.datetime().nullable(),
  timezone: z.string().nullable(),
  team: z.object({ done: count, total: count }).nullable(),
  returns: returnEvents.nullable(),
  outside: z.object({ before: returnEvents, after: returnEvents }).optional(),
  calendar: z
    .object({
      days: z.array(z.iso.date()),
      logged: z.array(z.iso.date()).nullable(),
    })
    .nullable(),
  findings: keys,
  untagged: keys,
  defectsComplete: z.boolean(),
  gaps: z.array(z.string()),
});
export const scorecardSchema = z.object({
  needsReview: z.boolean(),
  edited: z.boolean(),
  observed: z
    .object({
      subtasks: keys,
      done: keys,
      bugs: keys,
      unknown: keys,
      automatic: automatic.optional(),
    })
    .nullable(),
  inputs,
  baseline: inputs,
  metrics: z
    .array(z.object({ weight: z.number(), percent, level, points: percent }))
    .length(6),
  insufficient: z.boolean(),
  measured: percent,
  overall: percent,
  level,
});
export type Scorecard = z.infer<typeof scorecardSchema>;
export type SprintEvidence = z.infer<typeof automatic>;
export type Inputs = Scorecard["inputs"];
