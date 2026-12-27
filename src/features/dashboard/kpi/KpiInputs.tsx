import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import ModalDialog, {
  ModalBody,
  ModalHeader,
  ModalFooter,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import Button from "@atlaskit/button/default/button";
import Textfield from "@atlaskit/textfield";
import { Fieldset, Label } from "@atlaskit/form";
import { errorMessage, saveKpi, workspaceKey } from "@/services/workspace";
import type { Inputs, Scorecard } from "@/types/kpi";
import type { Snapshot, WorkspaceData } from "@/types/workspace";
import { useDashboard } from "../context";

const groups = [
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

export function KpiInputs({
  snapshot,
  card,
  close,
}: {
  snapshot: Snapshot;
  card: Scorecard;
  close: () => void;
}) {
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
  const o = card.observed;
  return (
    <ModalDialog
      width="medium"
      onClose={() => {
        if (!mutation.isPending) close();
      }}
      shouldReturnFocus
    >
      <ModalHeader hasCloseButton closeButtonLabel="Close KPI inputs">
        <ModalTitle>
          {sample ? "Sample inputs" : "Review KPI inputs"} ·{" "}
          {snapshot.report.name}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        <form id="kpi-form" onSubmit={submit}>
          <p className="mb-3 text-[13px] text-muted-foreground">
            {sample
              ? "This browser preview uses synthetic inputs. Edit your own sprint in Trackit for Windows."
              : "Check the automatic counts and enter any corrections. Leave unknowns blank. Assessor scores are entered manually."}
          </p>
          {o && (
            <div className="mb-4 rounded-md bg-muted px-3 py-2 text-[13px]">
              Jira snapshot · {o.subtasks.length} sub-tasks · {o.done.length}{" "}
              Done · {o.bugs.length} bugs
              {o.unknown.length > 0 &&
                " · " + o.unknown.length + " unknown types"}
              {!sample && o.automatic && card.edited && (
                <div className="mt-2">
                  <Button
                    type="button"
                    spacing="compact"
                    isDisabled={useCounts}
                    onClick={() => setUseCounts(true)}
                  >
                    Use latest Jira counts
                  </Button>
                </div>
              )}
            </div>
          )}
          {groups.map((group) => {
            const assessment = group.fields[0][0] === "lead";
            return (
              <Fieldset key={group.title} legend={group.title}>
                <div
                  className={
                    assessment
                      ? "grid grid-cols-3 gap-3"
                      : "grid grid-cols-2 gap-3"
                  }
                >
                  {group.fields.map(([key, label]) => (
                    <div key={key + String(useCounts && !assessment)}>
                      <Label htmlFor={"kpi-" + key}>{label}</Label>
                      <Textfield
                        id={"kpi-" + key}
                        name={key}
                        type="number"
                        isReadOnly={sample}
                        min={
                          key === "workingDays" || key === "teamTotal" ? 1 : 0
                        }
                        max={assessment ? 100 : 4294967295}
                        step={assessment ? "any" : 1}
                        defaultValue={
                          (useCounts && !assessment
                            ? card.baseline
                            : card.inputs)[key] ?? ""
                        }
                        placeholder="Unknown"
                      />
                      {!assessment && o?.automatic && (
                        <span className="text-xs text-muted-foreground">
                          Jira · {card.baseline[key] ?? "Unavailable"}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {group.help}
                </p>
              </Fieldset>
            );
          })}
        </form>
      </ModalBody>
      <ModalFooter>
        <div className="flex w-full flex-col gap-2">
          {mutation.isError && (
            <p role="alert" className="text-danger">
              {errorMessage(mutation.error)}
            </p>
          )}
          {confirmReset && (
            <p role="alert">
              Clear the saved inputs for this sprint and restore the Jira
              counts?
            </p>
          )}
          <div className="flex w-full items-center justify-end gap-2">
            {confirmReset ? (
              <>
                <Button onClick={() => setConfirmReset(false)}>
                  Keep inputs
                </Button>
                <Button
                  appearance="danger"
                  isLoading={mutation.isPending}
                  onClick={() => mutation.mutate(null)}
                >
                  Clear inputs
                </Button>
              </>
            ) : (
              <>
                {!sample && card.edited && (
                  <div className="mr-auto">
                    <Button
                      appearance="subtle"
                      isDisabled={mutation.isPending}
                      onClick={() => setConfirmReset(true)}
                    >
                      Reset to Jira
                    </Button>
                  </div>
                )}
                <Button
                  appearance="subtle"
                  isDisabled={mutation.isPending}
                  onClick={close}
                >
                  {sample ? "Close" : "Cancel"}
                </Button>
                {!sample && (
                  <Button
                    appearance="primary"
                    type="submit"
                    form="kpi-form"
                    isLoading={mutation.isPending}
                  >
                    Save inputs
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </ModalFooter>
    </ModalDialog>
  );
}
