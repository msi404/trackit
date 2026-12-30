import { focusManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePreference } from "@/lib/usePreference";
import {
  type JiraRequest,
  type JiraSection,
  refreshJira,
  workspaceFailure,
  workspaceKey,
} from "@/services/workspace";
import type { Snapshot, WorkspaceData } from "@/types/workspace";

const minute = 60_000;
const subscribe = (notify: () => void) => focusManager.subscribe(notify);
const visible = () => focusManager.isFocused();

function requiredSection(
  path: string,
  report?: string,
): JiraSection | undefined {
  switch (path) {
    case "/worklog":
      return "worklogs";
    case "/kpi":
      return "metrics";
    case "/tree":
      return "links";
    case "/":
      if (report === "Velocity chart") return "velocity";
      if (report === "Workload report") return "metrics";
  }
}

function sectionTime(snapshot: Snapshot | undefined, section: JiraSection) {
  const at = snapshot?.freshness?.[section];
  return at ? Date.parse(at) : 0;
}

function hasDetails(snapshot: Snapshot, key: string) {
  return (
    !!snapshot.ticketDetails?.[key] &&
    snapshot.deferredComments?.[key] === undefined &&
    !snapshot.missingComments.includes(key)
  );
}

export function useJiraRead(
  snapshot: Snapshot | undefined,
  target: JiraRequest,
  enabled = true,
) {
  const client = useQueryClient();
  const scope = snapshot?.scope;
  const prefix = ["jira", "refresh", scope?.project.id, scope?.sprint?.id];
  const coreKey = [...prefix, "check"];
  const queryKey = [...prefix, target];
  const core = target === "check";
  const section = !core && "section" in target ? target.section : undefined;
  const cachedAt = section ? sectionTime(snapshot, section) : 0;
  return useQuery({
    queryKey,
    enabled: enabled && !!snapshot,
    initialData: cachedAt ? true : undefined,
    initialDataUpdatedAt: cachedAt,
    queryFn: async () => {
      if (!snapshot) return false;
      // A Tauri read cannot be aborted after dispatch. Keep it shared while
      // navigating, but never publish into a different connection or session.
      const cache = client.getQueryCache();
      const owner = cache.find({ queryKey });
      const active = () => !!owner && owner === cache.find({ queryKey });
      if (!core) {
        const check = cache.find({ queryKey: coreKey });
        if (check?.state.fetchStatus === "fetching") await check.promise;
      }
      if (!active()) return false;
      const data = client.getQueryData<WorkspaceData>(workspaceKey);
      const current = data?.snapshots.find(
        (s) =>
          s.scope.project.id === snapshot.scope.project.id &&
          s.scope.sprint?.id === snapshot.scope.sprint?.id,
      );
      if (!current || current.unloaded || !data?.connected || data.sample)
        return false;
      if (
        !core &&
        "ticket" in target &&
        hasDetails(current, target.ticket) &&
        Date.now() - (client.getQueryState(coreKey)?.dataUpdatedAt ?? 0) <
          minute
      )
        return true;
      // Reconciliation may already have satisfied this read while it waited.
      if (
        section &&
        sectionTime(current, section) > 0 &&
        Date.now() - sectionTime(current, section) < minute
      )
        return true;
      const next = await refreshJira(
        current.scope,
        current.revision ?? current.report.asOf,
        target,
      );
      if (!active() || !next) return true;
      client.setQueryData<WorkspaceData>(workspaceKey, (prev) => {
        if (!prev?.connected || prev.sample || prev.site !== data.site)
          return prev;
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
    refetchOnWindowFocus: core
      ? (query) => (query.state.status !== "error" ? "always" : false)
      : false,
    refetchOnReconnect: ({ state }) => {
      if (state.status !== "error") return true;
      return workspaceFailure(state.error).kind === "network"
        ? "always"
        : false;
    },
    refetchInterval: (query) => {
      if (!core) return false;
      if (query.state.status !== "error") return minute;
      const { kind } = workspaceFailure(query.state.error);
      if (kind === "authentication") return false;
      return kind === "network" ? minute / 2 : 5 * minute;
    },
    retry: false,
    gcTime: 15 * minute,
  });
}

// Only reconcile previously loaded resources. The durable sweep time is
// independent of ticket edits and the foreground check has priority.
function overdue(
  snapshot: Snapshot | undefined,
  visibleSection: JiraSection | undefined,
) {
  const sweep = snapshot?.freshness?.reconciled;
  if (!snapshot || !sweep) return;
  const due = (key: JiraSection) =>
    key !== visibleSection &&
    Date.parse(sweep) - sectionTime(snapshot, key) >= 15 * minute;
  if (snapshot.kpi?.observed && due("metrics")) return "metrics";
  if (!snapshot.kpi?.observed && snapshot.worklogs && due("worklogs"))
    return "worklogs";
  if (snapshot.reports?.velocity && due("velocity")) return "velocity";
  if (
    snapshot.freshness?.links &&
    due("links") &&
    snapshot.report.tickets.some((t) => t.links.length)
  )
    return "links";
}

function useBackgroundRead(
  snapshot: Snapshot | undefined,
  section: JiraSection | undefined,
  idle: boolean,
) {
  const pending = overdue(snapshot, section);
  const [ready, setReady] = useState<JiraSection>();
  useEffect(() => {
    if (!idle || !pending) {
      setReady(undefined);
      return;
    }
    const timer = setTimeout(() => setReady(pending), 500);
    return () => clearTimeout(timer);
  }, [idle, pending]);
  useJiraRead(
    snapshot,
    { section: pending ?? "worklogs" },
    idle && !!pending && ready === pending,
  );
}

export function useAutoRefresh(
  snapshot: Snapshot | undefined,
  paused: boolean,
  path: string,
  report?: string,
) {
  const [mode, setMode] = usePreference(
    "trackit.autoRefresh",
    ["on", "off"] as const,
    "on",
  );
  const active = useSyncExternalStore(subscribe, visible);
  const enabled =
    !!snapshot && mode === "on" && active && !paused && path !== "/about";
  const check = useJiraRead(snapshot, "check", enabled);
  const validate = check.refetch;
  const lastCheck = check.dataUpdatedAt;
  useEffect(() => {
    if (!enabled || check.isError) return;
    const onFocus = () => {
      if (visible() && Date.now() - lastCheck > 1000)
        void validate({ cancelRefetch: false });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled, check.isError, validate, lastCheck]);
  const wanted = requiredSection(path, report);
  const section =
    wanted &&
    (snapshot?.scope.sprint || wanted === "worklogs" || wanted === "links")
      ? wanted
      : undefined;
  const allowSection =
    enabled && !!section && check.isSuccess && !check.isFetching;
  const extra = useJiraRead(
    snapshot,
    { section: section ?? "worklogs" },
    allowSection,
  );
  useBackgroundRead(
    snapshot,
    section,
    enabled &&
      check.isSuccess &&
      !check.isFetching &&
      (!section || (extra.isSuccess && !extra.isFetching)),
  );
  const refreshedAt = section ? sectionTime(snapshot, section) : 0;
  const lastRead = Math.max(extra.dataUpdatedAt, refreshedAt);
  const readSection = extra.refetch;
  // The visible scope owns the only timer. Independent resources follow it.
  useEffect(() => {
    if (!allowSection || extra.isFetching || extra.isError || !extra.isSuccess)
      return;
    if (
      check.dataUpdatedAt - lastRead >= minute - 1000 ||
      (snapshot?.freshness &&
        !refreshedAt &&
        check.dataUpdatedAt > extra.dataUpdatedAt)
    ) {
      void readSection({ cancelRefetch: false });
    }
  }, [
    allowSection,
    extra.isFetching,
    extra.isError,
    extra.isSuccess,
    check.dataUpdatedAt,
    extra.dataUpdatedAt,
    lastRead,
    refreshedAt,
    snapshot?.freshness,
    readSection,
  ]);
  const failed = check.isError
    ? check
    : section && extra.isError
      ? extra
      : undefined;
  const checking =
    enabled && (check.isFetching || (!!section && extra.isFetching));
  return {
    enabled,
    section,
    automatic: mode === "on",
    setAutomatic: (value: boolean) => setMode(value ? "on" : "off"),
    checking,
    offline: enabled && (check.isPaused || (!!section && extra.isPaused)),
    lastSuccess: check.dataUpdatedAt,
    retry: () => (failed ?? check).refetch({ cancelRefetch: false }),
    error:
      enabled && failed && !failed.isFetching
        ? workspaceFailure(failed.error)
        : undefined,
  };
}
