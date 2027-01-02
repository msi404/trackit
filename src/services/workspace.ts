import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { z } from "zod";
import { type Inputs, scorecardSchema } from "@/types/kpi";
import { reportsSchema } from "@/types/reports";
import {
  insightsSchema,
  jiraWorkspaceSchema,
  linkedTicketSchema,
  projectSchema,
  type Scope,
  type SyncProgress,
  snapshotSchema,
  sprintSchema,
  type WorkspaceData,
  worklogSchema,
  workspaceSchema,
} from "@/types/workspace";

export const workspaceKey = ["workspace"] as const;

export type JiraSection =
  "metrics" | "worklogs" | "links" | "velocity" | "scope";
export type JiraRequest =
  "check" | { section: JiraSection } | { ticket: string };

export async function refreshJira(
  scope: Scope,
  asOf: string,
  request: JiraRequest,
) {
  const result = await invoke<unknown>("refresh_jira", {
    scope,
    asOf,
    request,
  });
  return snapshotSchema.nullable().parse(result);
}

export async function saveCapacity(
  scope: Scope,
  asOf: string,
  hours: number | null,
) {
  return scorecardSchema.parse(
    await invoke("save_capacity", { scope, asOf, hours }),
  );
}

export async function setReturnExcluded(
  scope: Scope,
  asOf: string,
  id: string,
  excluded: boolean,
) {
  return scorecardSchema.parse(
    await invoke("set_return_excluded", { scope, asOf, id, excluded }),
  );
}

export async function saveKpi(
  scope: Scope,
  asOf: string,
  inputs: Inputs | null,
) {
  return scorecardSchema.parse(
    await invoke("save_kpi", { scope, asOf, inputs }),
  );
}

export async function loadLinkedTicket(key: string, sample: boolean) {
  const raw = sample
    ? (await import("@/fixtures/linked.json")).default.find(
        (item) => item.ticket.key === key,
      )
    : await invoke<unknown>("linked_ticket", { key });
  return linkedTicketSchema.parse(raw);
}

export async function loadSampleWorkspace() {
  const raw = isTauri()
    ? await invoke<unknown>("sample_workspace")
    : (await import("@/fixtures/workspace.json")).default;
  return workspaceSchema.parse(raw);
}

async function workspace(
  command: string,
  args?: Record<string, unknown>,
): Promise<WorkspaceData> {
  const raw = await invoke<unknown>(command, args);
  return { ...jiraWorkspaceSchema.parse(raw), sample: false };
}

export async function loadSelection(scope: Scope) {
  return snapshotSchema.parse(await invoke("load_selection", { scope }));
}

export async function loadWorkspace(): Promise<WorkspaceData> {
  if (isTauri()) return workspace("load_workspace");
  const samples = await loadSampleWorkspace();
  const worklogs = worklogSchema
    .array()
    .parse((await import("@/fixtures/worklogs.json")).default);
  const reports = reportsSchema
    .array()
    .parse((await import("@/fixtures/reports.json")).default);
  const insights = insightsSchema
    .array()
    .parse((await import("@/fixtures/insights.json")).default);
  const cards = scorecardSchema
    .array()
    .parse((await import("@/fixtures/kpi.json")).default);
  return {
    site: null,
    connected: false,
    sample: true,
    snapshots: samples.map((report, index) => ({
      worklogs: worklogs[index],
      insights: insights[index],
      reports: reports[index],
      kpi: cards[index],
      report,
      minutePrecision: false,
      excluded: [],
      missingComments: [],
      scope: {
        project: { key: "WEB", id: "1", name: "Atlas Web" },
        sprint: {
          id: index + 1,
          name: report.name,
          details: {
            state: index === 0 ? "active" : "closed",
            startDate: cards[index]?.observed?.automatic?.start ?? null,
            endDate: index === 0 ? "2026-12-25T15:00:00Z" : report.asOf,
            completeDate: index === 0 ? null : report.asOf,
          },
        },
      },
    })),
  };
}

export const connectJira = (site: string, remember: boolean) =>
  workspace("connect_jira", { site, remember });
export const disconnectJira = () => invoke<void>("disconnect_jira");
export const openTokenPage = () => invoke<void>("open_token_page");
export const openIssue = (key: string, commentId?: string) =>
  invoke<void>("open_jira_issue", { key, commentId: commentId ?? null });
export const previewAttachment = (key: string, attachmentId: string) =>
  invoke<{ src: string; reduced: boolean }>("preview_attachment", {
    key,
    attachmentId,
  });
export const projects = async () =>
  projectSchema.array().parse(await invoke("jira_projects"));
export const sprints = async (projectId: string) =>
  sprintSchema.array().parse(await invoke("jira_sprints", { projectId }));

export function syncJira(
  scope: Scope,
  notify: (progress: SyncProgress) => void,
) {
  const progress = new Channel<SyncProgress>();
  progress.onmessage = notify;
  return workspace("sync_jira", { scope, progress });
}

const failureSchema = z.object({
  kind: z.enum(["network", "rateLimit", "authentication", "other"]),
  message: z.string(),
});

export function workspaceFailure(
  error: unknown,
): z.infer<typeof failureSchema> {
  const result = failureSchema.safeParse(error);
  if (result.success) return result.data;
  return {
    kind: "other",
    message:
      typeof error === "string"
        ? error
        : "Could not read the workspace. Please try again.",
  };
}

export function errorMessage(error: unknown) {
  return workspaceFailure(error).message;
}
