import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  connectJira,
  disconnectJira,
  loadSelection,
  loadWorkspace,
  syncJira,
  workspaceFailure,
  workspaceKey,
} from "@/services/workspace";
import type { Scope, SyncProgress, WorkspaceData } from "@/types/workspace";
import { useAutoRefresh } from "./useAutoRefresh";

export type Step = "connect" | "choose" | "manage" | "remove";

export function useWorkspace(path: string, report?: string) {
  // biome-ignore lint/style/noNonNullAssertion: Atlaskit requires a non-null element ref and reads it after the trigger mounts.
  const settingsTrigger = useRef<HTMLButtonElement>(null!);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: workspaceKey,
    queryFn: loadWorkspace,
    networkMode: "always",
    staleTime: Infinity,
    retry: false,
  });
  const [selected, setSelected] = useState(0);
  const [step, setStep] = useState<Step | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<{
    failure: ReturnType<typeof workspaceFailure>;
    at: number;
  }>();
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState<SyncProgress>();
  const data = query.data;
  const current = data?.snapshots[selected];

  function show(next: Step | null) {
    setStep(next);
    setError(undefined);
  }

  async function run(message: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(message);
    setProgress(undefined);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError({ failure: workspaceFailure(err), at: Date.now() });
    } finally {
      setBusy("");
      setProgress(undefined);
    }
  }

  function replace(data: WorkspaceData, index = 0) {
    client.setQueryData(workspaceKey, data);
    setSelected(index);
  }

  async function importScope(scope: Scope) {
    setBusy("Reading your Jira tickets");
    const result = await syncJira(scope, setProgress);
    // A full import also resolves any failed automatic check for this scope.
    client.setQueriesData(
      { queryKey: ["jira", "refresh", scope.project.id, scope.sprint?.id] },
      () => true,
    );
    client.setQueryData(
      ["jira", "refresh", scope.project.id, scope.sprint?.id, "check"],
      true,
    );
    // A manual refresh returns summaries of other scopes. Preserve any
    // already loaded local views of the same session and revision.
    const previous = client.getQueryData<WorkspaceData>(workspaceKey);
    replace({
      ...result,
      snapshots: result.snapshots.map((s) =>
        s.unloaded
          ? (previous?.snapshots.find(
              (old) =>
                !old.unloaded &&
                old.scope.project.id === s.scope.project.id &&
                old.scope.sprint?.id === s.scope.sprint?.id &&
                (old.revision ?? old.report.asOf) ===
                  (s.revision ?? s.report.asOf),
            ) ?? s)
          : s,
      ),
    });

    show(null);
  }

  const sync = (scope: Scope) =>
    run("Reading your Jira tickets", () => importScope(scope));
  const refresh = useAutoRefresh(
    data?.connected && !data.sample ? current : undefined,
    !!step || !!busy || editing,
    path,
    report,
  );
  if (
    !step &&
    error?.failure.kind === "network" &&
    refresh.lastSuccess > error.at
  ) {
    setError(undefined);
  }
  const connect = (site: string, remember: boolean) =>
    run("Waiting for Windows sign-in", async () => {
      const result = await connectJira(site, remember);
      client.removeQueries({ queryKey: ["jira"] });
      const position = result.snapshots.findIndex(
        (s) =>
          s.scope.project.id === current?.scope.project.id &&
          s.scope.sprint?.id === current?.scope.sprint?.id,
      );
      replace(result, Math.max(0, position));
      if (position >= 0) {
        show(null);
        await importScope(result.snapshots[position].scope);
      } else show("choose");
    });

  const disconnect = () =>
    run("Removing the local workspace", async () => {
      await disconnectJira();
      client.removeQueries({ queryKey: ["jira"] });
      replace({ sample: false, site: null, connected: false, snapshots: [] });
      show(null);
    });

  const activity =
    busy && progress?.total
      ? `${busy} · ${progress.done} / ${progress.total}`
      : busy;
  return {
    settingsTrigger,
    query,
    data,
    current,
    selected,
    select: (index: number) => {
      const saved = data?.snapshots[index];
      if (!saved) return;
      if (!saved.unloaded) {
        setSelected(index);
        setError(undefined);
        return;
      }
      void run("Opening saved tickets", async () => {
        const loaded = await loadSelection(saved.scope);
        client.setQueryData<WorkspaceData>(
          workspaceKey,
          (prev) =>
            prev && {
              ...prev,
              snapshots: prev.snapshots.map((s) => (s === saved ? loaded : s)),
            },
        );
        setSelected(index);
      });
    },
    step,
    editing,
    setEditing,
    refresh,
    show,
    connect,
    sync,
    disconnect,
    error: error?.failure,
    activity,
  };
}
export type WorkspaceController = ReturnType<typeof useWorkspace>;
