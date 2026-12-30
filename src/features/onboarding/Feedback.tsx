import Button from "@atlaskit/button/default/button";
import SectionMessage from "@atlaskit/section-message";
import Spinner from "@atlaskit/spinner";
import type { WorkspaceController } from "./useWorkspace";

export const Feedback = ({
  controller: c,
}: {
  controller: WorkspaceController;
}) => {
  if (c.activity)
    return (
      <div role="status" className="flex items-center gap-3 py-2">
        <Spinner size="small" />
        {c.activity}
      </div>
    );
  const error = c.error || c.refresh.error;
  if (!error) return null;
  const network = error.kind === "network";
  const scope = c.current?.scope;
  const canRetry = network && scope && !c.step && c.data?.connected;
  return (
    <div role={network ? "status" : "alert"}>
      <SectionMessage appearance={network ? "warning" : "error"}>
        {error.message} {c.current && "Your saved snapshot is still available."}{" "}
        {canRetry && (
          <>
            {c.refresh.enabled
              ? "Trackit will retry automatically with your existing connection."
              : "You can retry with your existing connection."}{" "}
            <Button
              spacing="compact"
              isDisabled={c.refresh.offline || c.refresh.checking}
              onClick={() => (c.error ? c.sync(scope) : c.refresh.retry())}
            >
              Retry now
            </Button>
          </>
        )}
        {error.kind === "authentication" && c.step !== "connect" && (
          <Button
            appearance="subtle"
            spacing="compact"
            onClick={() => c.show("connect")}
          >
            Reconnect
          </Button>
        )}
      </SectionMessage>
    </div>
  );
};
