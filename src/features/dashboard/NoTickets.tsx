import Button from "@atlaskit/button/default/button";
import { EmptyView } from "@/components/EmptyView";
import { useDashboard } from "./context";

export const NoTickets = () => {
  const { snapshot, chooseScope } = useDashboard();
  return (
    <EmptyView
      kind="tickets"
      description={
        snapshot?.excluded.length
          ? "Refresh from Jira to try loading the missing history."
          : "Select another project or sprint, or refresh after a ticket is assigned to you."
      }
      primaryAction={
        chooseScope && (
          <Button appearance="primary" onClick={chooseScope}>
            Choose another project or sprint
          </Button>
        )
      }
      header={
        snapshot?.excluded.length
          ? "No complete histories available."
          : "No tickets are currently assigned to you in this scope."
      }
    />
  );
};
