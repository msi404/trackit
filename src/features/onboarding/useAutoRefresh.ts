import { focusManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { usePreference } from "@/lib/usePreference";
import {
  refreshJira,
  workspaceFailure,
  workspaceKey,
} from "@/services/workspace";
import type { Snapshot, WorkspaceData } from "@/types/workspace";

const minute = 60_000;
const subscribe = (notify: () => void) => focusManager.subscribe(notify);
const visible = () => focusManager.isFocused();

export function useJiraRead(
  snapshot: Snapshot | undefined,
  target: { path: string } | { ticket: string },
  enabled = true,
) {
  const client = useQueryClient();
  const scope = snapshot?.scope;
  const screen = "path" in target;
  // A new screen or ticket starts its own read. Updating the snapshot does
  // not change this key, so a successful read cannot trigger a refresh loop.
  const queryKey = [
    "jira",
    "refresh",
    scope?.project.id,
    scope?.sprint?.id,
    target,
  ];
  return useQuery({
    queryKey,
    enabled: enabled && !!snapshot,
    queryFn: async ({ signal }) => {
      if (!snapshot) return false;
      const initial = !client.getQueryState(queryKey)?.dataUpdatedAt;
      const request = !screen
        ? target
        : initial &&
            ["/kpi", "/dashboard", "/tree", "/worklog"].includes(target.path)
          ? "reconcile"
          : "check";
      const next = await refreshJira(
        snapshot.scope,
        snapshot.report.asOf,
        request,
      );
      if (signal.aborted || !next) return false;
      // A ticket read and a screen check may overlap. The desktop serializes
      // writes, and each result may only advance its own scope.
      client.setQueryData<WorkspaceData>(workspaceKey, (prev) => {
        if (!prev?.connected || prev.sample) return prev;
        return {
          ...prev,
          snapshots: prev.snapshots.map((s) =>
            s.scope.project.id === next.scope.project.id &&
            s.scope.sprint?.id === next.scope.sprint?.id &&
            Date.parse(s.report.asOf) <= Date.parse(next.report.asOf)
              ? next
              : s,
          ),
        };
      });
      return true;
    },
    staleTime: minute,
    refetchOnReconnect: ({ state }) => {
      if (state.status !== "error") return true;
      return workspaceFailure(state.error).kind === "network"
        ? "always"
        : false;
    },
    refetchInterval: (query) => {
      if (!screen) return false;
      if (query.state.status !== "error") return minute;
      const { kind } = workspaceFailure(query.state.error);
      if (kind === "authentication") return false;
      return kind === "network" ? minute / 2 : 5 * minute;
    },
    retry: false,
    gcTime: 0,
  });
}

export function useAutoRefresh(
  snapshot: Snapshot | undefined,
  paused: boolean,
  path: string,
) {
  const [mode, setMode] = usePreference(
    "trackit.autoRefresh",
    ["on", "off"] as const,
    "on",
  );
  const active = useSyncExternalStore(subscribe, visible);
  const enabled =
    !!snapshot && mode === "on" && active && !paused && path !== "/about";
  // Keep the same query while editing. Closing a short-lived dialog should
  // not immediately re-read the sprint and flag just-saved KPI corrections.
  const check = useJiraRead(snapshot, { path }, enabled);
  return {
    enabled,
    automatic: mode === "on",
    setAutomatic: (value: boolean) => setMode(value ? "on" : "off"),
    checking: enabled && check.isFetching,
    offline: enabled && check.isPaused,
    lastSuccess: check.dataUpdatedAt,
    retry: () => check.refetch({ cancelRefetch: false }),
    error:
      enabled && check.isError && !check.isFetching
        ? workspaceFailure(check.error)
        : undefined,
  };
}
