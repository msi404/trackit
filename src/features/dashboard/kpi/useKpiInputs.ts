import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { saveKpi, workspaceKey } from "@/services/workspace";
import type { Inputs, Scorecard } from "@/types/kpi";
import type { Snapshot, WorkspaceData } from "@/types/workspace";
import { useDashboard } from "../context";

export const groups = [
  {
    title: "Sprint achievement",
    fields: [
      ["assigned", "Assigned sub-tasks"],
      ["done", "Done sub-tasks"],
    ],
    help: "Exclude cancellations closed from To Do without work. Check QA rejections before counting Done.",
  },
  {
    title: "Quality",
    fields: [
      ["reviewReturns", "Code review returns"],
      ["qaReturns", "QA returns"],
    ],
    help: "Count Progress review → In Development or Pending, and Ready for QA, In QA or Done → Pending or To Do. Exclude environment returns only when documented by the tester.",
  },
  {
    title: "Team sprint success",
    fields: [
      ["teamDone", "Team Done"],
      ["teamTotal", "Team sub-tasks"],
    ],
    help: "Enter aggregate counts for the whole team, including your own sub-tasks.",
  },
  {
    title: "Bug score",
    fields: [
      ["bugs", "Assigned bugs"],
      ["findings", "Review or security findings"],
    ],
    help: "Jira counts include untagged bugs created during this sprint. Check the issue types and labels for findings. Each counts as half a bug.",
  },
  {
    title: "Daily worklog",
    fields: [
      ["daysLogged", "Days with time logged"],
      ["workingDays", "Working days"],
    ],
    help: "Distinct Sunday–Thursday dates with time you logged on your assigned sprint issues.",
  },
  {
    title: "Manual assessment",
    fields: [
      ["lead", "Tech lead"],
      ["pm", "Project manager"],
      ["reviewer", "Code reviewer"],
    ],
    help: "Each score is out of 100. All three are needed for the assessed score.",
  },
] as const;
export const useKpiInputs = (
  snapshot: Snapshot,
  card: Scorecard,
  close: () => void,
) => {
  const { sample } = useDashboard();
  const client = useQueryClient();
  const [confirmReset, setConfirmReset] = useState(false);
  const [useCounts, setUseCounts] = useState(false);
  const mutation = useMutation({
    mutationFn: (inputs: Inputs | null) =>
      saveKpi(snapshot.scope, snapshot.report.asOf, inputs),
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
      close();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sample || mutation.isPending) return;
    const values = new FormData(event.currentTarget);
    const inputs = { ...card.inputs };
    for (const group of groups)
      for (const [key] of group.fields) {
        const value = values.get(key);
        inputs[key] = value === null || value === "" ? null : Number(value);
      }
    mutation.mutate(inputs);
  }

  return {
    sample,
    confirmReset,
    setConfirmReset,
    useCounts,
    setUseCounts,
    mutation,
    submit,
  };
};
