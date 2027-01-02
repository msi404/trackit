import { createContext, useContext } from "react";
import type { JiraSection } from "@/services/workspace";
import type { Report, Snapshot, Ticket } from "@/types/workspace";

export type TicketTab = "history" | "comments" | "links";

type DashboardState = {
  snapshot?: Snapshot;
  snapshots?: Snapshot[];
  chooseScope?: () => void;
  editing: boolean;
  setEditing: (value: boolean) => void;
  refreshing: boolean;
  loadingSection?: JiraSection;
  automatic?: boolean;
  localAi?: boolean;
  report: Report;
  open: (ticket: Ticket, tab?: TicketTab) => void;
  sample: boolean;
  activityDate: (iso: string) => string;
  missingComments: string[];
  status: string;
  filter: (next: string) => void;
};
export const DashboardContext = createContext<DashboardState | null>(null);

export function useDashboard() {
  const state = useContext(DashboardContext);
  if (!state) throw new Error("The dashboard requires a workspace");
  return state;
}
