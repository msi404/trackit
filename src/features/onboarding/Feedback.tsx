import Spinner from "@atlaskit/spinner";
import SectionMessage from "@atlaskit/section-message";
import Button from "@atlaskit/button/default/button";
import type { WorkspaceController } from "./useWorkspace";

export function Feedback({
  controller: c,
}: {
  controller: WorkspaceController;
}) {
  if (c.activity)
    return (
      <div role="status" className="flex items-center gap-3 py-2">
        <Spinner size="small" />
        {c.activity}
      </div>
    );
  const error = c.error || c.refresh.error;
  if (!error) return null;
  return (
    <div role="alert">
      <SectionMessage appearance="error">
        {error} {c.current && "Your saved snapshot is still available."}
        {c.step !== "connect" && (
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
}
