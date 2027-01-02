import Button from "@atlaskit/button/default/button";
import { Fieldset, Label } from "@atlaskit/form";
import ModalDialog, {
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@atlaskit/modal-dialog";
import Textfield from "@atlaskit/textfield";
import { errorMessage } from "@/services/workspace";
import type { Scorecard } from "@/types/kpi";
import type { Snapshot } from "@/types/workspace";
import { groups, useKpiInputs } from "./useKpiInputs";

export const KpiInputs = ({
  snapshot,
  card,
  close,
}: {
  snapshot: Snapshot;
  card: Scorecard;
  close: () => void;
}) => {
  const {
    sample,
    confirmReset,
    setConfirmReset,
    useCounts,
    setUseCounts,
    mutation,
    submit,
  } = useKpiInputs(snapshot, card, close);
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
              {o.unknown.length > 0 && ` · ${o.unknown.length} unknown types`}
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
                      <Label htmlFor={`kpi-${key}`}>{label}</Label>
                      <Textfield
                        id={`kpi-${key}`}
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
                          {key === "qaReturns" || key === "reviewReturns"
                            ? "After exclusions"
                            : "Jira"}{" "}
                          · {card.baseline[key] ?? "Unavailable"}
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
              counts? Individual exclusions in Returns will be kept.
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
};
