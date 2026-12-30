import { useNavigate } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { useJiraRead } from "@/features/onboarding/useAutoRefresh";
import type { WorkspaceController } from "@/features/onboarding/useWorkspace";
import type { Snapshot, Ticket } from "@/types/workspace";
import type { TicketTab } from "./context";
import { activityDateLabel, dateLabel } from "./format";

export const useReportView = (
  snapshot: Snapshot,
  controller: WorkspaceController,
) => {
  const [selected, select] = useState<{
    key: string;
    tab: TicketTab;
  } | null>(null);
  const open = useCallback(
    (ticket: Ticket, tab: TicketTab = "history") =>
      select({ key: ticket.key, tab }),
    [],
  );
  const { report, missingComments, minutePrecision } = snapshot;
  const ticket = selected
    ? report.tickets.find((t) => t.key === selected.key)
    : undefined;
  if (selected && !ticket) select(null);
  const detail = useJiraRead(
    controller.refresh.enabled && ticket ? snapshot : undefined,
    { ticket: ticket?.key ?? "" },
  );
  const navigate = useNavigate();
  const activityDate = minutePrecision ? dateLabel : activityDateLabel;

  return {
    selected,
    close: () => select(null),
    open,
    report,
    missingComments,
    ticket,
    detail,
    viewTree: () => {
      if (!ticket) return;
      select(null);
      void navigate({ to: "/tree", search: { ticket: ticket.key } });
    },
    activityDate,
  };
};
