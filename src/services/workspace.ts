import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import {
  workspaceSchema,
  jiraWorkspaceSchema,
  projectSchema,
  sprintSchema,
  type Scope,
  type WorkspaceData,
  type SyncProgress,
} from "@/types/workspace";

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

export async function loadWorkspace(): Promise<WorkspaceData> {
  if (isTauri()) return workspace("load_workspace");
  const samples = await loadSampleWorkspace();
  return {
    site: null,
    connected: false,
    sample: true,
    snapshots: samples.map((report, index) => ({
      report,
      minutePrecision: false,
      excluded: [],
      missingComments: [],
      scope: {
        project: { key: "WEB", id: "1", name: "Atlas Web" },
        sprint: { id: index + 1, name: report.name },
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

export function errorMessage(error: unknown) {
  return typeof error === "string"
    ? error
    : "Could not read the workspace. Please try again.";
}
