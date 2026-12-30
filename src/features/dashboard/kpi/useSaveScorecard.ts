import { useMutation, useQueryClient } from "@tanstack/react-query";
import { workspaceKey } from "@/services/workspace";
import type { Scorecard } from "@/types/kpi";
import type { Snapshot, WorkspaceData } from "@/types/workspace";

export function useSaveScorecard<T>(
  snapshot: Snapshot,
  mutationFn: (value: T) => Promise<Scorecard>,
  afterSave?: () => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (kpi) => {
      client.setQueryData<WorkspaceData>(
        workspaceKey,
        (prev) =>
          prev && {
            ...prev,
            snapshots: prev.snapshots.map((s) =>
              s === snapshot ? { ...s, kpi } : s,
            ),
          },
      );
      afterSave?.();
    },
  });
}
