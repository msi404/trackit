import type { MouseEvent } from "react";
import type { Ticket } from "@/types/workspace";
import { useDashboard } from "../context";

export const useTicketRow = () => {
  const { open } = useDashboard();
  return (ticket: Ticket) => ({
    key: ticket.key,
    onClick: ({ currentTarget }: MouseEvent) => {
      currentTarget
        .querySelector<HTMLButtonElement>('button[data-link="report-ticket"]')
        ?.focus({ preventScroll: true });
      open(ticket);
    },
  });
};
