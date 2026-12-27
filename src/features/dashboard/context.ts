import { createContext, useContext } from "react";
import type { Report, Ticket } from "@/types/workspace";

export type TicketTab = "history" | "comments";

type DashboardState = {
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
