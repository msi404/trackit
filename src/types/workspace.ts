import { z } from "zod";
import { scorecardSchema } from "./kpi";

const status = z.string().min(1);
const reason = z.enum([
  "Bug",
  "Clarification",
  "Business question",
  "Uncategorized",
]);
const ms = z.number().int().nonnegative();
const timestamp = z.iso.datetime({ offset: true });
const total = z.object({ status, elapsedMs: ms });
const comment = z.object({
  id: z.string(),
  author: z.string(),
  text: z.string(),
  at: timestamp,
});
const visit = total.extend({
  at: timestamp,
  ongoing: z.boolean(),
  completed: z.boolean(),
  reason: reason.nullable(),
  explanation: z.string().optional(),
  area: z
    .enum([
      "Backend",
      "Frontend",
      "Test environment",
      "Product",
      "External dependency",
    ])
    .optional(),
  reviewedCount: z.number().int().nonnegative(),
  sources: z.array(
    z.object({
      commentId: z.string().min(1),
      signals: z.array(z.string().min(1)).min(1),
    }),
  ),
  relatedKeys: z.array(z.string()),
});
const issueType = {
  issueType: z.string().nullish(),
  subtask: z.boolean().nullish(),
};
const link = z.object({
  ...issueType,
  key: z.string(),
  title: z.string(),
  relation: z.string(),
  status: z.string().nullable(),
  priority: z.string().nullish(),
  assignee: z.string().nullish(),
});
const ticket = z.object({
  ...issueType,
  key: z.string(),
  title: z.string(),
  totalMs: ms,
  totals: z.array(total),
  visits: z.array(visit).min(1),
  links: z.array(link),
  comments: z.array(comment),
});
export const linkedTicketSchema = z.union([
  z.object({ ticket, missingComments: z.boolean(), asOf: timestamp }),
  z.object({ links: z.array(link) }),
]);
export type LinkedTicket = z.infer<typeof linkedTicketSchema>;
const dashboard = z.object({
  name: z.string(),
  asOf: timestamp,
  totalMs: ms,
  pendingCount: z.number().int().nonnegative(),
  tickets: z.array(ticket),
  totals: z.array(total),
  reasons: z.array(z.object({ reason, count: z.number().int().positive() })),
});
export const workspaceSchema = z.array(dashboard).min(1);
export type Report = z.infer<typeof dashboard>;
export type Ticket = z.infer<typeof ticket>;
export type Status = z.infer<typeof status>;
export type Reason = z.infer<typeof reason>;
export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  key: z.string(),
});
export const sprintSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  details: z
    .object({
      state: z.enum(["active", "closed", "future"]),
      startDate: timestamp.nullable(),
      endDate: timestamp.nullable(),
      completeDate: timestamp.nullable(),
    })
    .nullish(),
});
const scope = z.object({
  project: projectSchema,
  sprint: sprintSchema.nullable(),
});
export const insightsSchema = z.object({
  points: z.boolean(),
  done: z.number().nonnegative(),
  total: z.number().nonnegative(),
  count: z.number().int().nonnegative(),
  doneCount: z.number().int().nonnegative(),
  percent: z.number().min(0).max(100).nullable(),
  plannedTimePercent: z.number().nonnegative().nullable(),
  through: timestamp,
  items: z.array(
    z.object({
      key: z.string(),
      visitIndex: z.number().int().nonnegative(),
      elapsedMs: ms.nullable(),
      points: z.number().nonnegative().nullable(),
      reasons: z.array(z.string()),
    }),
  ),
  flagsMissing: z.boolean(),
  burndown: z.array(
    z.object({
      at: z.number(),
      remaining: z.number().nullable(),
      percent: z.number().nullable(),
      guideline: z.number().nullable(),
    }),
  ),
});
export type Insights = z.infer<typeof insightsSchema>;
export const snapshotSchema = z.object({
  insights: insightsSchema.nullish(),
  kpi: scorecardSchema.nullish(),
  scope,
  report: dashboard,
  minutePrecision: z.boolean(),
  excluded: z.array(z.string()),
  missingComments: z.array(z.string()),
});
export const jiraWorkspaceSchema = z.object({
  site: z.string().nullable(),
  connected: z.boolean(),
  snapshots: z.array(snapshotSchema),
});
export type Project = z.infer<typeof projectSchema>;
export type Sprint = z.infer<typeof sprintSchema>;
export type Scope = z.infer<typeof scope>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type WorkspaceData = z.infer<typeof jiraWorkspaceSchema> & {
  sample: boolean;
};
export type SyncProgress = { done: number; total: number };
