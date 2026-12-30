import { useMemo, useState } from "react";
import type { Ticket } from "@/types/workspace";
import { ticketActivity } from "./activity";
import { type TicketTab, useDashboard } from "./context";
import { usePage } from "./usePage";

export const useTicketDetail = (ticket: Ticket, initialTab: TicketTab) => {
  const [status, select] = useState<string>();
  const { sample, activityDate, missingComments } = useDashboard();
  const unavailable = missingComments.includes(ticket.key);
  const { groups, sources } = useMemo(() => ticketActivity(ticket), [ticket]);
  const history = status
    ? groups.filter((g) => g.visit.status === status)
    : groups;
  const thread = usePage(ticket.comments);
  const pageNotes = new Set(thread.items);

  const [tab, changeTab] = useState(
    { history: 0, comments: 1, links: 2 }[initialTab],
  );

  return {
    status,
    select,
    sample,
    activityDate,
    unavailable,
    commentGroups: groups.flatMap(({ visit, comments, index }) => {
      const notes = comments.filter((note) => pageNotes.has(note));
      return notes.length ? [{ visit, index, notes }] : [];
    }),
    sources,
    history,
    thread,

    tab,
    changeTab,
  };
};
