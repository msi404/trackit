import { z } from "zod";
import { scorecardSchema } from "./kpi";
import { reportsSchema } from "./reports";

const status = z.string().min(1);
const statusCategory = z.enum(["toDo", "inProgress", "done"]);
export type StatusCategory = z.infer<typeof statusCategory>;
export const reason = z.enum([
  "Bug",
  "Clarification",
  "Business question",
  "Dependency blocker",
  "Test environment",
  "Missing access",
  "Missing test data",
  "Deployment delay",
  "Accidental move",
  "Uncategorized",
]);
const ms = z.number().int().nonnegative();
const timestamp = z.iso.datetime({ offset: true });
const total = z.object({ status, elapsedMs: ms });
const ticketTime = z.object({
  startIndex: z.int().nonnegative(),
  endIndex: z.int().nonnegative(),
  totalMs: ms,
  totals: z.array(total),
});
const comment = z.object({
  id: z.string(),
  author: z.string(),
  statusUpdate: z.boolean().optional(),
  answeredBy: z.string().min(1).optional(),
  text: z.string(),
  mentions: z
    .array(z.tuple([z.int().nonnegative(), z.int().positive()]))
    .optional(),
  reply: z.object({ id: z.string().min(1), inferred: z.boolean() }).optional(),
  at: timestamp,
});
const visit = total.extend({
  resolvedAt: timestamp.optional(),
  at: timestamp,
  exceedsDay: z.boolean().optional(),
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
export const link = z.object({
  statusCategory: statusCategory.nullish(),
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
  leadTime: ticketTime,
  cycleTime: ticketTime.nullable(),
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
const worklogTotal = z.object({
  seconds: z.int().positive(),
  count: z.int().positive(),
  targetSeconds: z.int().nonnegative().nullable(),
  jiraSeconds: z.int().nonnegative().optional(),
});
export const worklogSchema = z.object({
  timezone: z.string().nullable(),
  start: timestamp.nullable(),
  through: timestamp,
  unavailable: z.array(z.string()),
  entries: z.array(
    z.object({
      id: z.string().min(1),
      key: z.string().min(1),
      day: z.iso.date(),
      started: timestamp,
      loggedAt: timestamp.nullable(),
      updated: timestamp.nullable(),
      seconds: z.int().positive(),
    }),
  ),
  seconds: z.int().nonnegative(),
  days: z.record(z.iso.date(), worklogTotal),
  tickets: z.record(z.string(), worklogTotal),
});
export type WorklogReport = z.infer<typeof worklogSchema>;
export const jiraDocument = z.object({
  type: z.literal("doc"),
  version: z.literal(1),
  content: z.array(z.looseObject({ type: z.string() })),
});
export const ticketDetailsSchema = z.object({
  statusCategory: statusCategory.nullish(),
  document: jiraDocument.nullish(),
  attachments: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        image: z.boolean(),
        created: z.string().nullable(),
        author: z.string().nullable(),
      }),
    )
    .nullish(),
  priority: z.string().nullish(),
  points: z.number().nullish(),
  labels: z.string().array().nullish(),
  versions: z.string().array().nullish(),
  due: z.string().nullish(),
  description: z.string().nullable(),
  assignee: z.string().nullable(),
  reporter: z.string().nullable(),
  sprints: z.array(z.string()).nullable(),
  components: z.array(z.string()).nullable(),
  originalSeconds: z.int().nonnegative().nullable(),
  spentSeconds: z.int().nonnegative().nullable(),
  remainingSeconds: z.int().nonnegative().nullable(),
  parent: z
    .object({
      key: z.string(),
      title: z.string().nullable(),
      kind: z.string().nullable(),
      status: z.string().nullable(),
    })
    .nullable(),
});
export type TicketDetails = z.infer<typeof ticketDetailsSchema>;
export const snapshotSchema = z.object({
  revision: z.string().optional(),
  unloaded: z.boolean().optional(),
  reloadSelections: z.boolean().optional(),
  freshness: z
    .object({
      worklogs: z.string().nullish(),
      metrics: z.string().nullish(),
      velocity: z.string().nullish(),
      scope: z.string().nullish(),
      links: z.string().nullish(),
      reconciled: z.string().nullish(),
    })
    .optional(),
  deferredComments: z.record(z.string(), z.int().nonnegative()).optional(),
  commentDocuments: z.record(z.string(), jiraDocument).optional(),
  ticketDetails: z.record(z.string(), ticketDetailsSchema).optional(),
  reports: reportsSchema.optional(),
  avatars: z
    .object({
      images: z.array(
        z
          .string()
          .regex(/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/),
      ),
      comments: z.record(z.string(), z.int().nonnegative()),
      assignees: z.record(z.string(), z.int().nonnegative()),
      reporters: z.record(z.string(), z.int().nonnegative()).optional(),
      uploaders: z.record(z.string(), z.int().nonnegative()).optional(),
    })
    .optional(),
  worklogs: worklogSchema.nullish(),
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
